// Background inbox (M2 plan 5c, design §7.1): every incoming v4 message of every chat is
// decrypted as soon as this device is online, in server order, whether or not its chat is
// open. One queue per conversation, exclusive across the tabs of this browser through a
// Web Lock; the cursor is re-read inside the lock, so a second tab finds the work done and
// reads the cache. `no_key` on another user's message starts a key request (lib/v4/repair).
// The inbox never marks messages read.
import type { Http } from './http';
import type { InboxCursor, InboxStore } from './inboxStore';
import { KeyedLock, type LockManagerLike } from './lock';
import type { ConvRef, Messenger, ServerMessage, Shown } from './messenger';
import type { KeyRepair } from './repair';

export type DecryptState = 'ok' | 'waiting' | 'failed';
export interface InboxEvent { conversationId: number; messageId: number; editSeq: number; state: DecryptState; shown: Shown }
export type InboxConv = ConvRef & { lastMessageId?: number };

export interface InboxDeps {
    messenger: Messenger;
    repair: KeyRepair;
    store: InboxStore;
    http: Http;
    me: { userId: number; deviceId: number };
    locks?: LockManagerLike;
    /** Conversations processed at once during catch-up (default 2). */
    concurrency?: number;
    /** Drops the cached plaintext of a deleted message. */
    forget?: (messageId: number) => Promise<void>;
}

const PAGE = 100;
export const EPOCH = '1970-01-01T00:00:00.000Z';

export function asMessages(data: unknown): ServerMessage[] {
    const list = Array.isArray(data) ? data : (data as { messages?: unknown } | null)?.messages;
    return Array.isArray(list) ? (list as ServerMessage[]).filter((m) => m && Number.isSafeInteger(m.id)) : [];
}

export interface Changes { serverTime: string; messages: ServerMessage[]; deletedIds: number[] }

export function asChanges(data: unknown): Changes | null {
    const d = data as { serverTime?: unknown; messages?: unknown; deletedIds?: unknown } | null;
    if (!d || typeof d.serverTime !== 'string' || !Array.isArray(d.deletedIds)) return null;
    return {
        serverTime: d.serverTime,
        messages: asMessages(d.messages),
        deletedIds: d.deletedIds.filter((x): x is number => Number.isSafeInteger(x)),
    };
}

/** The server time a message last changed (edit or scheduled delivery), for paging the changes feed. */
export function changedAt(m: ServerMessage): string | null {
    const x = m as ServerMessage & { editedAt?: string | null; scheduledAt?: string | null };
    const times = [x.editedAt, x.scheduledAt].filter((t): t is string => typeof t === 'string');
    return times.sort().at(-1) ?? null;
}

export class Inbox {
    private readonly lock: KeyedLock<number>;
    private readonly results = new Map<string, InboxEvent>();
    private readonly caughtUp = new Set<number>();
    private readonly listeners = new Set<(e: InboxEvent) => void>();

    constructor(private readonly d: InboxDeps) {
        this.lock = new KeyedLock<number>(`vesper-inbox-${d.me.deviceId}`, d.locks);
        // Re-reads of answered key requests run under the same per-chat lock (review C2).
        d.repair.useConversationLock((conv, fn) => this.lock.run(conv, fn));
    }

    /** The socket dropped: chats must be caught up again before live messages (review I2). */
    disconnected(): void {
        this.caughtUp.clear();
    }

    subscribe(fn: (e: InboxEvent) => void): () => void {
        this.listeners.add(fn);
        return () => { this.listeners.delete(fn); };
    }

    result(messageId: number, editSeq: number): Promise<InboxEvent> | undefined {
        const e = this.results.get(`${messageId}:${editSeq}`);
        return e ? Promise.resolve(e) : undefined;
    }

    /** Resolves when this chat is caught up: runs its catch-up if it has not run yet (review C2). */
    waitFor(conv: ConvRef): Promise<void> {
        if (conv.type !== 'DIRECT' && conv.type !== 'GROUP') return Promise.resolve();
        return this.lock.run(conv.id, async () => {
            if (!this.caughtUp.has(conv.id)) await this.catchUpConv(conv).catch(() => undefined);
        });
    }

    /** Reads one message the open chat loaded over HTTP, under the chat's lock (review C2). */
    open(conv: ConvRef, msg: ServerMessage): Promise<InboxEvent> {
        return this.lock.run(conv.id, () => this.process(conv, msg));
    }

    private emit(e: InboxEvent): void {
        this.results.set(`${e.messageId}:${e.editSeq}`, e);
        for (const fn of this.listeners) {
            try { fn(e); } catch { /* a listener must not stop the inbox */ }
        }
    }

    private async process(conv: ConvRef, msg: ServerMessage): Promise<InboxEvent> {
        // A message with an open key request never resets the session again (review I1).
        const pending = await this.d.repair.pending(msg.id);
        const shown = await this.d.messenger.show(conv, msg, 'http', pending ? { noReset: true } : {});
        let state: DecryptState = 'ok';
        if (!shown.ok) {
            const eligible = shown.reason === 'no_key' && msg.senderId !== this.d.me.userId
                && (conv.type === 'GROUP' || !!shown.hadEnvelope);
            state = pending ? 'waiting'
                : eligible ? await this.d.repair.request(conv, msg).catch(() => 'waiting' as const)
                : 'failed';
        }
        const e: InboxEvent = { conversationId: conv.id, messageId: msg.id, editSeq: msg.editSeq, state, shown };
        this.emit(e);
        return e;
    }

    private async getList(url: string): Promise<ServerMessage[]> {
        return asMessages((await this.d.http.get<unknown>(url)).data);
    }

    /** Runs under the chat's lock: new messages after the cursor, then the changes feed. */
    private async catchUpConv(conv: InboxConv): Promise<void> {
        const base = `/conversations/${conv.id}/messages`;
        let cur: InboxCursor | null = await this.d.store.loadCursor(conv.id);
        if (!cur) {
            // New device or wiped storage: only the newest page (older ones on scroll / history).
            const around = conv.lastMessageId ?? Number.MAX_SAFE_INTEGER;
            const page = (await this.getList(`${base}?around=${around}&take=${PAGE}`)).sort((a, b) => a.id - b.id);
            for (const m of page) await this.process(conv, m);
            const newest = page.at(-1) as (ServerMessage & { createdAt?: string }) | undefined;
            cur = { afterId: newest?.id ?? 0, changesSince: newest?.createdAt ?? EPOCH };
            await this.d.store.saveCursor(conv.id, cur);
        } else {
            // Always one `after` call: the chat list may be stale after a reconnect (review I2).
            for (;;) {
                const page = await this.getList(`${base}?after=${cur.afterId}&take=${PAGE}`);
                for (const m of page) {
                    await this.process(conv, m);
                    cur = { ...cur, afterId: Math.max(cur.afterId, m.id) };
                }
                await this.d.store.saveCursor(conv.id, cur);
                if (page.length < PAGE) break;
            }
        }
        for (;;) {
            const since = encodeURIComponent(cur.changesSince);
            const ch = asChanges((await this.d.http.get<unknown>(`${base}/changes?since=${since}&take=${PAGE}`)).data);
            if (!ch) break;
            for (const id of ch.deletedIds) await this.d.forget?.(id).catch(() => undefined);
            for (const m of ch.messages) await this.process(conv, m);
            const full = ch.messages.length === PAGE;
            const next = full ? changedAt(ch.messages[PAGE - 1]) ?? ch.serverTime : ch.serverTime;
            cur = { ...cur, changesSince: next };
            await this.d.store.saveCursor(conv.id, cur);
            if (!full) break;
        }
        this.caughtUp.add(conv.id);
        await this.d.messenger.flushHistory(conv.id).catch(() => undefined);
    }

    /** Catches up every DM and group (`concurrency` at a time), then settles and answers key requests. */
    async catchUp(convs: InboxConv[]): Promise<void> {
        const list = convs.filter((c) => c.type === 'DIRECT' || c.type === 'GROUP');
        let next = 0;
        const worker = async () => {
            while (next < list.length) {
                const c = list[next++];
                await this.lock.run(c.id, () => this.catchUpConv(c)).catch(() => undefined);
            }
        };
        await Promise.all(Array.from({ length: Math.min(this.d.concurrency ?? 2, list.length) }, worker));
        await this.settle();
        await this.d.repair.answerIncoming().catch(() => 0);
    }

    /** Re-reads answered key requests and reports their new state. */
    async settle(): Promise<void> {
        const settled = await this.d.repair.settle().catch(() => []);
        for (const s of settled) {
            this.emit({
                conversationId: s.conversationId, messageId: s.messageId, editSeq: s.editSeq, state: s.state,
                shown: s.shown ?? { ok: false, reason: 'no_key' },
            });
        }
    }

    /** A live socket message (onMessage / messageEdited / messageScheduled) for any chat. */
    push(conv: ConvRef, msg: ServerMessage): Promise<InboxEvent> {
        return this.lock.run(conv.id, async () => {
            if (!this.caughtUp.has(conv.id)) {
                // Messages before this one may be missing here: take them in order first.
                await this.catchUpConv({ ...conv, lastMessageId: msg.id }).catch(() => undefined);
                const done = this.results.get(`${msg.id}:${msg.editSeq}`);
                if (done) return done;
            }
            const e = await this.process(conv, msg);
            const cur = await this.d.store.loadCursor(conv.id);
            if (cur && msg.id > cur.afterId) await this.d.store.saveCursor(conv.id, { ...cur, afterId: msg.id });
            void this.d.messenger.flushHistory(conv.id).catch(() => undefined);
            return e;
        });
    }
}
