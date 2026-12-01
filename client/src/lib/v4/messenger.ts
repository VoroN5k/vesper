// v4 messaging for direct chats and groups (M2 plan 5a): builds sendMessage / editMessage
// payloads and turns server messages into payloads. Reading order: local cache → this
// device's DR envelope or group key message → own history envelope. After a first
// decryption through a device or group key, the reader's own history envelope is written
// back (batched), so its other devices and a later reinstall read the message too.
import { bindingBytes, newClientMsgId, type Binding } from './binding';
import { UntrustedDeviceError, UserIdentityChangedError, type DeviceDirectory } from './directory';
import { unb64 } from './encoding';
import { messageTag, previewTag } from './cacheTag';
import type { GroupKeys } from './groupKeys';
import { unwrapMessageKey, wrapMessageKey } from './historyEnvelope';
import type { InboxStore } from './inboxStore';
import { httpStatus, type Http } from './http';
import {
    CONTENT_PREFIX, decryptMessage, dmEnvelopeAad, encryptDirect, encryptGroup, type IncomingV4, type V4Deps,
} from './messageCrypto';
import type { V4Payload } from './payload';
import { IdentityChangedError, type DeviceSessions } from './sessions';

export interface ServerMessage {
    id: number;
    conversationId: number;
    senderId: number;
    senderDeviceId: number | null;
    clientMsgId: string | null;
    editSeq: number;
    content: string;
    envelopes?: Array<{ deviceId: number; ciphertext: string }>;
    groupKeyMessage?: string | null;
    historyEnvelope?: string | null;
}

export type Shown =
    | { ok: true; payload: V4Payload }
    /** `hadEnvelope`: this device had a DR envelope for the message (plan 5c: reset + key request). */
    | { ok: false; reason: 'no_key' | 'bad_content' | 'bad_payload' | 'not_v4'; hadEnvelope?: boolean };

/** Session failures that mean this device's state is lost (plan 5c review, I1); others never reset. */
const RESET_ON = new Set(['failed', 'no_session']);
/** Key-repair answers only for messages sent within this window (plan 5c review, C1). */
const REPAIR_WINDOW_MS = 7 * 24 * 3600 * 1000;
export interface ConvRef { id: number; type: 'DIRECT' | 'GROUP' }
type Envelopes = Array<{ deviceId: number; ciphertext: string }>;

/** The DM peer has no registered device (never finished setting up): nothing can be sent. */
export class NoRecipientDevices extends Error {
    constructor() { super('the recipient has no devices'); }
}

export interface MessengerDeps {
    v4: Omit<V4Deps, 'drEncrypt' | 'drDecrypt'>;
    sessions: DeviceSessions;
    groups: GroupKeys;
    directory: DeviceDirectory;
    http: Http;
    /** Payload cache; entries are bound to the message by tags (lib/v4/cacheTag.ts). */
    cache: {
        load(id: number, tag: string): Promise<V4Payload | null>;
        save(id: number, tag: string, preview: string, p: V4Payload): Promise<void>;
    };
    me: { userId: number; deviceId: number };
    now?: () => number;
    /** Plan 5c send log: which devices each sent message was wrapped for (ghost-device rule). */
    sendLog?: Pick<InboxStore, 'logSend' | 'loadSend'>;
    /** Fire-and-forget POST that survives the page closing (fetch keepalive); used by flushAll. */
    keepalive?: (url: string, body: unknown) => void;
}

const CLIENT_MSG_ID = /^[0-9a-f]{32}$/;
const HISTORY_BATCH = 100;
const HISTORY_THROTTLE_MS = 2000;

interface QueuedEnvelope { messageId: number; editSeq: number; ciphertext: string }

export class Messenger {
    private readonly deps: V4Deps;
    private readonly queue = new Map<number, QueuedEnvelope[]>();
    private readonly lastFlush = new Map<number, number>();
    private readonly now: () => number;

    constructor(private readonly d: MessengerDeps) {
        this.deps = {
            ...d.v4,
            drEncrypt: (device, plaintext, aad) => d.sessions.encrypt(device, plaintext, aad),
            drDecrypt: (device, envelope, aad, senderUserId) => d.sessions.decryptDetailed(device, envelope, aad, { senderUserId }),
        };
        this.now = d.now ?? Date.now;
    }

    /** This device's id (key-request events carry the device they are for). */
    get deviceId(): number {
        return this.d.me.deviceId;
    }

    private binding(conversationId: number, clientMsgId: string, editSeq: number): Binding {
        return { conversationId, senderUserId: this.d.me.userId, senderDeviceId: this.d.me.deviceId, clientMsgId, editSeq };
    }

    /** DR envelopes for every device of the DM peer (none for saved messages). */
    private async sealDirect(conv: ConvRef, b: Binding, payload: V4Payload) {
        const peers = (await this.d.directory.membersOf(conv.id)).filter((u) => u !== this.d.me.userId);
        const devices = (await Promise.all(peers.map((u) => this.d.directory.devicesOf(u)))).flat().map((x) => x.id);
        if (peers.length > 0 && devices.length === 0) throw new NoRecipientDevices();
        const sent = await encryptDirect(this.deps, b, payload, devices);
        if (devices.length > 0 && sent.envelopes.length === 0) throw new Error('could not encrypt for any recipient device');
        return {
            sealed: { content: sent.content, envelopes: sent.envelopes, historyEnvelope: sent.historyEnvelope },
            wrappedFor: sent.envelopes.map((e) => e.deviceId),
        };
    }

    private async sealGroup(conv: ConvRef, b: Binding, payload: V4Payload) {
        return this.d.groups.withSender(conv.id, async (senderBytes, distributedTo) => {
            const r = await encryptGroup(this.deps, b, payload, { senderBytes });
            return {
                newSenderBytes: r.newSenderBytes,
                result: {
                    sealed: { content: r.content, groupKeyMessage: r.groupKeyMessage, historyEnvelope: r.historyEnvelope },
                    wrappedFor: distributedTo,
                },
            };
        });
    }

    /** Seals the payload and records in the send log which devices got the key (never fails the send). */
    private async seal(conv: ConvRef, b: Binding, payload: V4Payload):
        Promise<{ content: string; historyEnvelope: string; envelopes?: Envelopes; groupKeyMessage?: string }> {
        const { sealed, wrappedFor } = conv.type === 'GROUP'
            ? await this.sealGroup(conv, b, payload) : await this.sealDirect(conv, b, payload);
        await this.d.sendLog?.logSend(b.clientMsgId, b.editSeq, { conversationId: conv.id, devices: wrappedFor, at: this.now() })
            .catch(() => undefined);
        return sealed;
    }

    /** Group members left out at the last send because their security key changed (QA S1). */
    keyChangedUsers(conversationId: number): number[] {
        return this.d.groups.keyChangedUsers(conversationId);
    }

    async prepareSend(conv: ConvRef, payload: V4Payload, opts: { replyToId?: number; scheduledAt?: string } = {}) {
        const clientMsgId = newClientMsgId();
        const sealed = await this.seal(conv, this.binding(conv.id, clientMsgId, 0), payload);
        return {
            conversationId: conv.id, clientMsgId, senderDeviceId: this.d.me.deviceId, ...sealed,
            ...(opts.replyToId !== undefined ? { replyToId: opts.replyToId } : {}),
            ...(opts.scheduledAt !== undefined ? { scheduledAt: opts.scheduledAt } : {}),
        };
    }

    async prepareEdit(conv: ConvRef, msg: ServerMessage, payload: V4Payload) {
        if (!msg.clientMsgId || msg.senderId !== this.d.me.userId) throw new Error('only own v4 messages can be edited');
        const editSeq = msg.editSeq + 1;
        const sealed = await this.seal(conv, this.binding(conv.id, msg.clientMsgId, editSeq), payload);
        return { messageId: msg.id, editSeq, senderDeviceId: this.d.me.deviceId, ...sealed };
    }

    /** Never throws: anything unexpected is `no_key`. */
    /** `noReset`: never forget the DR session for this read (a key request for it is pending). */
    async show(conv: ConvRef, msg: ServerMessage, source: 'http' | 'socket', opts: { adoptInit?: boolean; noReset?: boolean } = {}): Promise<Shown> {
        try {
            return await this.open(conv, msg, source, opts);
        } catch {
            return { ok: false, reason: 'no_key' };
        }
    }

    private async open(conv: ConvRef, msg: ServerMessage, source: 'http' | 'socket', opts: { adoptInit?: boolean; noReset?: boolean }): Promise<Shown> {
        if (!msg.clientMsgId || !CLIENT_MSG_ID.test(msg.clientMsgId) || msg.senderDeviceId === null
            || !msg.content?.startsWith(CONTENT_PREFIX) || !Number.isSafeInteger(msg.editSeq)) {
            return { ok: false, reason: 'not_v4' };
        }
        const tag = await messageTag({ ...msg, conversationId: conv.id });
        const cached = await this.d.cache.load(msg.id, tag).catch(() => null);
        if (cached) return { ok: true, payload: cached };

        const own = msg.senderId === this.d.me.userId;
        const binding: Binding = {
            conversationId: conv.id, senderUserId: msg.senderId, senderDeviceId: msg.senderDeviceId,
            clientMsgId: msg.clientMsgId, editSeq: msg.editSeq,
        };
        const input: IncomingV4 = {
            content: msg.content, binding,
            // A socket broadcast carries the SENDER's history envelope: only ours is usable.
            historyEnvelope: source === 'socket' && !own ? null : msg.historyEnvelope ?? null,
        };
        const groupMessage = conv.type === 'GROUP' && !own && msg.groupKeyMessage ? msg.groupKeyMessage : null;
        // DM: this device's DR envelope. Group: only a key-repair answer (plan 5c §7.5).
        input.envelope = own ? undefined : msg.envelopes?.find((e) => e.deviceId === this.d.me.deviceId)?.ciphertext;
        const deps: V4Deps = opts.adoptInit
            ? { ...this.deps, drDecrypt: (device, envelope, aad, senderUserId) => this.d.sessions.decryptDetailed(device, envelope, aad, { adoptInit: true, senderUserId }) }
            : this.deps;
        const withReceiver = async (refresh: boolean) => {
            if (!groupMessage) return input;
            const receiver = await this.d.groups.receiverFor(conv.id, msg.senderDeviceId!, msg.senderId, { refresh });
            return receiver ? { ...input, groupKeyMessage: groupMessage, receiver: { receiverBytes: receiver } } : input;
        };

        let r = await decryptMessage(deps, await withReceiver(false));
        if (!r.ok && r.reason === 'no_key' && groupMessage) {
            r = await decryptMessage(deps, await withReceiver(true)); // the sender may have rotated its chain
        }
        if (!r.ok) {
            const { drFailure, ...failure } = r;
            if (r.reason !== 'no_key' || !input.envelope) return failure;
            // Another reader (tab, inbox, open chat) may have opened it meanwhile and spent the key.
            const cachedNow = await this.d.cache.load(msg.id, tag).catch(() => null);
            if (cachedNow) return { ok: true, payload: cachedNow };
            // Nothing opened although this device had an envelope and its session state looks
            // lost (plan 5c §7.3): the next send to that device starts a fresh X3DH.
            if (!opts.noReset && drFailure && RESET_ON.has(drFailure)) {
                await this.d.sessions.markBroken(msg.senderDeviceId).catch(() => false);
            }
            return { ...failure, hadEnvelope: true };
        }
        try {
            if (r.newReceiverBytes) await this.d.groups.saveReceiver(conv.id, msg.senderDeviceId, msg.senderId, r.newReceiverBytes);
            const preview = await previewTag(conv.id, msg.senderId, msg.content);
            await this.d.cache.save(msg.id, tag, preview, r.payload).catch(() => undefined);
            if (r.source !== 'history') await this.queueHistory(msg, binding, r.mk);
        } finally {
            r.mk.fill(0);
        }
        return { ok: true, payload: r.payload };
    }

    /**
     * Key repair answer (plan 5c §7.4, ghost-device rule): only for this device's own message
     * and only for a device the send log lists. `mk` comes from our own history envelope (bound
     * to binding + content hash) and is re-wrapped on a fresh X3DH session to the requester's
     * PINNED identity (C1). Null = refuse (deliberate); throws on transient errors (retry later).
     */
    async rewrapFor(msg: ServerMessage, requesterDeviceId: number): Promise<string | null> {
        if (msg.senderId !== this.d.me.userId || msg.senderDeviceId !== this.d.me.deviceId) return null;
        if (!msg.clientMsgId || !CLIENT_MSG_ID.test(msg.clientMsgId) || !msg.historyEnvelope
            || !msg.content?.startsWith(CONTENT_PREFIX) || !Number.isSafeInteger(msg.editSeq)) return null;
        const entry = await this.d.sendLog?.loadSend(msg.clientMsgId, msg.editSeq).catch(() => null);
        if (!entry || entry.conversationId !== msg.conversationId || !entry.devices.includes(requesterDeviceId)) return null;
        if (this.now() - entry.at > REPAIR_WINDOW_MS) return null;
        const data = unb64(msg.content.slice(CONTENT_PREFIX.length));
        if (!data) return null;
        const binding: Binding = {
            conversationId: msg.conversationId, senderUserId: msg.senderId, senderDeviceId: msg.senderDeviceId,
            clientMsgId: msg.clientMsgId, editSeq: msg.editSeq,
        };
        const { hash } = await this.d.v4.wasm.v4ContentHash(data);
        const mk = await unwrapMessageKey(this.d.v4.ring.keys, this.d.v4.ring.userId, { ...binding, contentHash: hash }, msg.historyEnvelope);
        if (!mk) return null;
        try {
            try {
                const { plaintext } = await this.d.v4.wasm.v4DecryptContent(mk, bindingBytes(binding), data);
                plaintext.fill(0);
            } catch {
                return null;                                    // content does not match our key
            }
            try {
                await this.d.sessions.restart(requesterDeviceId);
            } catch (e) {
                // Never wrap to a substituted key, a rogue device or a user whose identity changed (QA S1).
                if (e instanceof IdentityChangedError || e instanceof UntrustedDeviceError || e instanceof UserIdentityChangedError) return null;
                throw e;
            }
            return await this.d.sessions.encrypt(requesterDeviceId, mk, dmEnvelopeAad(binding, hash));
        } finally {
            mk.fill(0);
        }
    }

    private async queueHistory(msg: ServerMessage, binding: Binding, mk: Uint8Array): Promise<void> {
        const data = unb64(msg.content.slice(CONTENT_PREFIX.length));
        const hk = this.d.v4.ring.keys.get(this.d.v4.ring.current);
        if (!data || !hk) return;
        const { hash } = await this.d.v4.wasm.v4ContentHash(data);
        const ciphertext = await wrapMessageKey(hk, this.d.v4.ring.current, this.d.v4.ring.userId, { ...binding, contentHash: hash }, mk);
        const list = this.queue.get(msg.conversationId) ?? [];
        if (!list.some((q) => q.messageId === msg.id && q.editSeq === msg.editSeq)) {
            list.push({ messageId: msg.id, editSeq: msg.editSeq, ciphertext });
        }
        this.queue.set(msg.conversationId, list);
    }

    /**
     * Sends every queued history envelope now, ignoring the throttle (tab hidden or closing,
     * plan 5c §7.1); with `keepalive` (page closing) through the keepalive POST.
     */
    async flushAll(opts: { keepalive?: boolean } = {}): Promise<void> {
        for (const [conversationId, list] of [...this.queue]) {
            if (!list.length) continue;
            // keepalive only when the page is going away (no answer can be read then); otherwise
            // the normal request, which keeps the batch on failure (plan 5c review, I6).
            if (opts.keepalive && this.d.keepalive) {
                for (let i = 0; i < list.length; i += HISTORY_BATCH) {
                    this.d.keepalive(`/conversations/${conversationId}/history-envelopes`, { items: list.slice(i, i + HISTORY_BATCH) });
                }
                this.queue.delete(conversationId);
            } else {
                this.lastFlush.delete(conversationId);
                await this.flushHistory(conversationId);
            }
        }
    }

    /** Sends queued history envelopes (≤ 100 per request, at most one request per 2 s per chat). */
    async flushHistory(conversationId: number): Promise<void> {
        const list = this.queue.get(conversationId);
        if (!list?.length) return;
        const last = this.lastFlush.get(conversationId);
        if (last !== undefined && this.now() - last < HISTORY_THROTTLE_MS) return;
        this.lastFlush.set(conversationId, this.now());
        const batch = list.slice(0, HISTORY_BATCH);
        const post = (items: QueuedEnvelope[]) =>
            this.d.http.post(`/conversations/${conversationId}/history-envelopes`, { items });
        try {
            await post(batch);
        } catch (e) {
            const status = httpStatus(e);
            if (status === undefined || status >= 500 || status === 429) return; // transient: keep and retry
            if (status === 409 || status === 404) {
                // The server stores all or nothing: one edited or deleted message must not cost
                // the others their envelope. Retry one by one; drop only the items still refused.
                for (const item of batch) await post([item]).catch(() => undefined);
            }
            // 400/403 (malformed, no longer a member): drop the batch.
        }
        this.queue.set(conversationId, (this.queue.get(conversationId) ?? []).filter((q) => !batch.includes(q)));
    }
}
