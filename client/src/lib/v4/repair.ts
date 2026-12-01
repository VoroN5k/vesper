// Key repair (M2 plan 5c, design §7.2 and §7.4).
//
// Requester: after `no_key` on another user's v4 message, this device asks the message's
// sending device (persisted on the server for 7 days) and remembers the request locally;
// `settle` re-reads answered messages, re-asks when an answer still does not open (the
// server allows 3 attempts), and reports refused or expired ones as failed.
// Answerer: `answerIncoming` handles requests addressed to this device. Whether to answer
// is decided by `Messenger.rewrapFor` from the local send log (ghost-device rule).
import { httpStatus, type Http } from './http';
import type { InboxStore, RequestState } from './inboxStore';
import { KeyedLock, type LockManagerLike } from './lock';
import type { ConvRef, Messenger, ServerMessage, Shown } from './messenger';

export type RepairState = 'waiting' | 'failed';
export interface Settled { conversationId: number; messageId: number; editSeq: number; state: 'ok' | 'waiting' | 'failed'; shown?: Shown }

export interface KeyRepairDeps {
    http: Http;
    store: InboxStore;
    messenger: Messenger;
    me: { userId: number; deviceId: number };
    /** The chat a message belongs to (type needed to read it again); null if unknown. */
    conversation(id: number): ConvRef | null;
    locks?: LockManagerLike;
    now?: () => number;
}

const REQUEST_TTL_MS = 7 * 24 * 3600 * 1000;
const SEND_LOG_TTL_MS = 30 * 24 * 3600 * 1000;
const INCOMING_PAGE = 100;

interface OutgoingRow { messageId: number; status: 'PENDING' | 'ANSWERED' | 'REFUSED' }
interface IncomingRow { id: number; requesterDeviceId: number; message: ServerMessage }

const isInt = (x: unknown): x is number => Number.isSafeInteger(x);

function parseOutgoing(data: unknown): OutgoingRow[] {
    if (!Array.isArray(data)) return [];
    return data.flatMap((r: Record<string, unknown> | null) =>
        r && isInt(r.messageId) && (r.status === 'PENDING' || r.status === 'ANSWERED' || r.status === 'REFUSED')
            ? [{ messageId: r.messageId, status: r.status }] : []);
}

function parseIncoming(data: unknown): IncomingRow[] {
    if (!Array.isArray(data)) return [];
    return data.flatMap((r: Record<string, unknown> | null) => {
        const m = r?.message as Record<string, unknown> | undefined;
        if (!r || !isInt(r.id) || !isInt(r.requesterDeviceId) || !m) return [];
        if (!isInt(m.id) || !isInt(m.conversationId) || !isInt(m.senderId) || !isInt(m.editSeq)) return [];
        if (typeof m.content !== 'string' || typeof m.clientMsgId !== 'string' || !isInt(m.senderDeviceId)) return [];
        const message: ServerMessage = {
            id: m.id, conversationId: m.conversationId, senderId: m.senderId, senderDeviceId: m.senderDeviceId,
            clientMsgId: m.clientMsgId, editSeq: m.editSeq, content: m.content,
            historyEnvelope: typeof m.historyEnvelope === 'string' ? m.historyEnvelope : null,
        };
        return [{ id: r.id, requesterDeviceId: r.requesterDeviceId, message }];
    });
}

export class KeyRepair {
    private readonly lock: KeyedLock<number>;
    private readonly now: () => number;
    /** Runs a re-read under the chat's inbox lock (set by the Inbox; plan 5c review, C2). */
    private withConversation: <T>(conversationId: number, fn: () => Promise<T>) => Promise<T> = (_c, fn) => fn();
    private settling: Promise<Settled[]> | null = null;
    private settleAgain: Promise<Settled[]> | null = null;
    private answering: Promise<number> | null = null;
    private answerAgain: Promise<number> | null = null;

    constructor(private readonly d: KeyRepairDeps) {
        this.lock = new KeyedLock<number>(`vesper-repair-${d.me.deviceId}`, d.locks);
        this.now = d.now ?? Date.now;
    }

    useConversationLock(fn: <T>(conversationId: number, fn: () => Promise<T>) => Promise<T>): void {
        this.withConversation = fn;
    }

    /** Asks the sending device for the key of `msg`; `waiting` unless the server says it cannot be asked. */
    async request(conv: ConvRef, msg: ServerMessage): Promise<RepairState> {
        if (msg.senderId === this.d.me.userId) return 'failed';
        const local = await this.d.store.loadRequest(msg.id);
        const state: RequestState = local && local.editSeq === msg.editSeq
            ? local : { status: 'pending', conversationId: conv.id, editSeq: msg.editSeq, at: this.now() };
        return this.post(msg.id, state);
    }

    /** Whether this device has an open key request for the message. */
    async pending(messageId: number): Promise<boolean> {
        return (await this.d.store.loadRequest(messageId).catch(() => null)) !== null;
    }

    private async post(messageId: number, state: RequestState): Promise<RepairState> {
        try {
            const { data } = await this.d.http.post<{ status?: unknown }>('/key-requests', { messageId, deviceId: this.d.me.deviceId });
            if (data?.status === 'REFUSED') {
                await this.d.store.deleteRequest(messageId);
                return 'failed';
            }
            await this.d.store.saveRequest(messageId, { ...state, status: 'pending' });
            return 'waiting';
        } catch (e) {
            const status = httpStatus(e);
            if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
                await this.d.store.deleteRequest(messageId);
                return 'failed';
            }
            // Network, 5xx or rate limit: keep it and try again at the next settle.
            await this.d.store.saveRequest(messageId, { ...state, status: 'pending' });
            return 'waiting';
        }
    }

    private async refetch(conv: ConvRef, messageId: number): Promise<ServerMessage | null> {
        const { data } = await this.d.http.get<unknown>(`/conversations/${conv.id}/messages?around=${messageId}&take=1`);
        const list = Array.isArray(data) ? data : (data as { messages?: unknown } | null)?.messages;
        if (!Array.isArray(list)) return null;
        const m = (list as ServerMessage[]).find((x) => x?.id === messageId);
        return m && m.conversationId === conv.id ? m : null;
    }

    /**
     * Re-reads answered messages and resolves refused / expired ones. Concurrent calls share
     * one run plus at most one trailing run (plan 5c review, I4).
     */
    settle(): Promise<Settled[]> {
        if (!this.settling) {
            this.settling = this.settleOnce().finally(() => { this.settling = null; });
            return this.settling;
        }
        this.settleAgain ??= this.settling.catch(() => []).then(() => { this.settleAgain = null; return this.settle(); });
        return this.settleAgain;
    }

    private async settleOnce(): Promise<Settled[]> {
        const locals = await this.d.store.listRequests();
        if (locals.length === 0) return [];
        const { data } = await this.d.http.get<unknown>(`/key-requests/outgoing?deviceId=${this.d.me.deviceId}`);
        const rows = new Map(parseOutgoing(data).map((r) => [r.messageId, r]));
        const out: Settled[] = [];
        for (const [messageId, local] of locals) {
            const row = rows.get(messageId);
            const conv = this.d.conversation(local.conversationId);
            const report = (state: Settled['state'], shown?: Shown) =>
                out.push({ conversationId: local.conversationId, messageId, editSeq: local.editSeq, state, ...(shown ? { shown } : {}) });
            if (row?.status === 'PENDING') continue;
            if (row?.status === 'REFUSED' || (!row && this.now() - local.at > REQUEST_TTL_MS)) {
                await this.d.store.deleteRequest(messageId);
                report('failed');
                continue;
            }
            if (!conv) continue;                   // chat not loaded yet: keep it for a later settle (I5)
            if (!row) {
                // Never reached the server (offline at the time) or cleaned up early: ask again.
                if (await this.post(messageId, local) === 'failed') report('failed');
                continue;
            }
            // Under the chat's lock, so a tab or the open chat cannot read it at the same time (C2).
            const state = await this.withConversation(conv.id, async () => {
                if (!(await this.pending(messageId))) return null;   // another tab finished it
                const msg = await this.refetch(conv, messageId).catch(() => null);
                const shown = msg ? await this.d.messenger.show(conv, msg, 'http', { adoptInit: true, noReset: true }) : null;
                if (shown?.ok) {
                    await this.d.store.deleteRequest(messageId);
                    return { state: 'ok' as const, shown };
                }
                if (!msg) {
                    await this.d.store.deleteRequest(messageId);
                    return { state: 'failed' as const };
                }
                return { state: await this.post(messageId, local) };
            });
            if (state) report(state.state, 'shown' in state ? state.shown : undefined);
        }
        return out;
    }

    /**
     * Answers (or refuses) the requests addressed to this device, page by page; returns how
     * many were answered. A transient failure skips the row (retried later) instead of
     * refusing it (I3). Concurrent calls share one run plus one trailing run (I4).
     */
    answerIncoming(): Promise<number> {
        if (!this.answering) {
            this.answering = this.lock.run(0, () => this.answerAll()).finally(() => { this.answering = null; });
            return this.answering;
        }
        this.answerAgain ??= this.answering.catch(() => 0).then(() => { this.answerAgain = null; return this.answerIncoming(); });
        return this.answerAgain;
    }

    private async answerAll(): Promise<number> {
        let answered = 0;
        const skipped = new Set<number>();
        for (let page = 0; page < 20; page++) {
            const { data } = await this.d.http.get<unknown>(`/key-requests/incoming?deviceId=${this.d.me.deviceId}`);
            const rows = parseIncoming(data);
            let progressed = false;
            for (const req of rows) {
                if (skipped.has(req.id)) continue;
                let ciphertext: string | null;
                try {
                    ciphertext = await this.d.messenger.rewrapFor(req.message, req.requesterDeviceId);
                } catch {
                    skipped.add(req.id);         // transient: leave it PENDING for the next run
                    continue;
                }
                const body = ciphertext ? { deviceId: this.d.me.deviceId, ciphertext } : { deviceId: this.d.me.deviceId, refuse: true };
                try {
                    await this.d.http.post(`/key-requests/${req.id}/answer`, body);
                    progressed = true;
                    if (ciphertext) answered++;
                } catch {
                    skipped.add(req.id);         // closed meanwhile (edited, expired, another tab)
                }
            }
            if (rows.length < INCOMING_PAGE || !progressed) break;
        }
        return answered;
    }

    pruneSendLog(): Promise<number> {
        return this.d.store.pruneSendLog(this.now() - SEND_LOG_TTL_MS);
    }
}
