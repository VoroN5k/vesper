// Device-local records of the background inbox and key repair (M2 plan 5c, design §7):
// per-chat cursor, the state of this device's own key requests, and the send log the
// sending device answers key requests from (ghost-device rule, design §7.4). Everything is
// keyed by this device's id; malformed records read as absent.
import { cacheDelete, cacheGet, cacheKeys, cachePut } from '../cryptoDb';

export interface InboxCursor { afterId: number; changesSince: string }
export interface SendLogEntry { conversationId: number; devices: number[]; at: number }
export interface RequestState { status: 'pending' | 'answered'; conversationId: number; editSeq: number; at: number }

export interface InboxStore {
    loadCursor(conv: number): Promise<InboxCursor | null>;
    saveCursor(conv: number, c: InboxCursor): Promise<void>;
    loadRequest(messageId: number): Promise<RequestState | null>;
    saveRequest(messageId: number, r: RequestState): Promise<void>;
    deleteRequest(messageId: number): Promise<void>;
    listRequests(): Promise<Array<[number, RequestState]>>;
    logSend(clientMsgId: string, editSeq: number, e: SendLogEntry): Promise<void>;
    loadSend(clientMsgId: string, editSeq: number): Promise<SendLogEntry | null>;
    pruneSendLog(olderThan: number): Promise<number>;
}

/** Minimal key-value backend (IndexedDB store `inbox`, or a Map in tests). */
export interface Kv {
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    keys(prefix: string): Promise<string[]>;
}

export function memoryKv(): Kv {
    const m = new Map<string, unknown>();
    return {
        get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null),
        put: async (k, v) => { m.set(k, structuredClone(v)); },
        delete: async (k) => { m.delete(k); },
        keys: async (p) => [...m.keys()].filter((k) => k.startsWith(p)),
    };
}

const isInt = (x: unknown): x is number => Number.isSafeInteger(x);
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

function asCursor(r: unknown): InboxCursor | null {
    return isRecord(r) && isInt(r.afterId) && typeof r.changesSince === 'string'
        ? { afterId: r.afterId, changesSince: r.changesSince } : null;
}

function asRequest(r: unknown): RequestState | null {
    return isRecord(r) && (r.status === 'pending' || r.status === 'answered')
        && isInt(r.conversationId) && isInt(r.editSeq) && isInt(r.at)
        ? { status: r.status, conversationId: r.conversationId, editSeq: r.editSeq, at: r.at } : null;
}

function asSend(r: unknown): SendLogEntry | null {
    return isRecord(r) && isInt(r.conversationId) && isInt(r.at)
        && Array.isArray(r.devices) && r.devices.every(isInt)
        ? { conversationId: r.conversationId, devices: [...r.devices], at: r.at } : null;
}

export function inboxStoreOn(kv: Kv, deviceId: number): InboxStore {
    const cKey = (conv: number) => `c:${deviceId}:${conv}`;
    const rPrefix = `r:${deviceId}:`;
    const slPrefix = `sl:${deviceId}:`;
    const slKey = (id: string, seq: number) => `${slPrefix}${id}:${seq}`;
    return {
        loadCursor: async (conv) => asCursor(await kv.get(cKey(conv))),
        saveCursor: (conv, c) => kv.put(cKey(conv), c),
        loadRequest: async (id) => asRequest(await kv.get(rPrefix + id)),
        saveRequest: (id, r) => kv.put(rPrefix + id, r),
        deleteRequest: (id) => kv.delete(rPrefix + id),
        listRequests: async () => {
            const out: Array<[number, RequestState]> = [];
            for (const k of await kv.keys(rPrefix)) {
                const id = Number(k.slice(rPrefix.length));
                const r = asRequest(await kv.get(k));
                if (isInt(id) && r) out.push([id, r]);
            }
            return out;
        },
        logSend: (id, seq, e) => kv.put(slKey(id, seq), e),
        loadSend: async (id, seq) => asSend(await kv.get(slKey(id, seq))),
        pruneSendLog: async (olderThan) => {
            let n = 0;
            for (const k of await kv.keys(slPrefix)) {
                const e = asSend(await kv.get(k));
                if (!e || e.at < olderThan) { await kv.delete(k); n++; }
            }
            return n;
        },
    };
}

export function memoryInboxStore(deviceId = 1): InboxStore {
    return inboxStoreOn(memoryKv(), deviceId);
}

/** IndexedDB-backed store (`vesper-cache-v4` / `inbox`). */
export function idbInboxStore(deviceId: number): InboxStore {
    return inboxStoreOn({
        get: (k) => cacheGet<unknown>('inbox', k),
        put: (k, v) => cachePut('inbox', k, v),
        delete: (k) => cacheDelete('inbox', k),
        keys: (p) => cacheKeys('inbox', p),
    }, deviceId);
}
