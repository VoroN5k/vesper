// Per-device caches in IndexedDB (M2): Double Ratchet session state and decrypted message
// payloads (file keys live inside them since plan 5b; the old media_keys store is only cleared). Account keys and device keys live elsewhere (lib/v4/keyRingStore,
// wrapped by a non-extractable KEK). Wrapping these caches too is part of M3.
import { decodePayload, type V4Payload } from './v4/payload';

export const DB_NAME = 'vesper-cache-v4';
export const DB_VERSION = 3;

type StoreName = 'ratchet' | 'group' | 'msg_plaintext' | 'media_keys' | 'inbox';
const STORES: readonly StoreName[] = ['ratchet', 'group', 'msg_plaintext', 'media_keys', 'inbox'];
type RecordStore = 'ratchet' | 'group' | 'inbox';

function open(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            for (const name of STORES) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
        };
        req.onsuccess = () => res(req.result);
        req.onerror   = () => rej(req.error);
    });
}

function idbGet<T>(db: IDBDatabase, store: StoreName, key: string): Promise<T | null> {
    return new Promise((res, rej) => {
        const req = db.transaction(store, 'readonly').objectStore(store).get(key);
        req.onsuccess = () => res((req.result as T) ?? null);
        req.onerror   = () => rej(req.error);
    });
}

function idbPut(db: IDBDatabase, store: StoreName, key: string, value: unknown): Promise<void> {
    return new Promise((res, rej) => {
        const req = db.transaction(store, 'readwrite').objectStore(store).put(value, key);
        req.onsuccess = () => res();
        req.onerror   = () => rej(req.error);
    });
}

function idbDelete(db: IDBDatabase, store: StoreName, key: string): Promise<void> {
    return new Promise((res, rej) => {
        const req = db.transaction(store, 'readwrite').objectStore(store).delete(key);
        req.onsuccess = () => res();
        req.onerror   = () => rej(req.error);
    });
}

function idbClear(db: IDBDatabase, store: StoreName): Promise<void> {
    return new Promise((res, rej) => {
        const req = db.transaction(store, 'readwrite').objectStore(store).clear();
        req.onsuccess = () => res();
        req.onerror   = () => rej(req.error);
    });
}

// ── Session and group-chain records (lib/v4/sessions.ts, lib/v4/groupKeys.ts) ──
// Values are structured-cloned records; Uint8Array fields survive as they are.

export async function cacheGet<T>(store: RecordStore, key: string): Promise<T | null> {
    return idbGet<T>(await open(), store, key);
}

export async function cachePut(store: RecordStore, key: string, value: unknown): Promise<void> {
    await idbPut(await open(), store, key, value);
}

export async function cacheDelete(store: RecordStore, key: string): Promise<void> {
    await idbDelete(await open(), store, key);
}

/** Keys of `store` that start with `prefix` (plan 5c: inbox send-log pruning, request listing). */
export async function cacheKeys(store: 'inbox', prefix: string): Promise<string[]> {
    const db = await open();
    return new Promise((res, rej) => {
        const req = db.transaction(store, 'readonly').objectStore(store)
            .getAllKeys(IDBKeyRange.bound(prefix, `${prefix}￿`));
        req.onsuccess = () => res(req.result.map(String));
        req.onerror   = () => rej(req.error);
    });
}

// ── Decrypted payload cache: (messageId, editSeq) → payload, so a reload does not re-decrypt.
// Re-validated on load: the cache sits in the same origin as everything else (M3 wraps it).

export async function savePayload(msgId: number, tag: string, preview: string, payload: V4Payload): Promise<void> {
    const db = await open();
    const json = JSON.stringify(payload);
    await idbPut(db, 'msg_plaintext', `${msgId}:${tag}`, { json });
    await idbPut(db, 'msg_plaintext', `latest:${msgId}`, { preview, json });
}

/** A self-destruct deadline recorded for a cached message (epoch ms). */
export function isPastDeadline(rec: { deadline?: unknown } | null, now: number): boolean {
    return !!rec && typeof rec.deadline === 'number' && rec.deadline <= now;
}

/** Remembers when a cached payload must be forgotten (plan 5b: self-destruct). */
export async function markPayloadExpiry(msgId: number, deadline: number): Promise<void> {
    await idbPut(await open(), 'msg_plaintext', `exp:${msgId}`, { deadline });
}

/** True (and the cache is dropped) when the message's self-destruct deadline has passed. */
async function expiredInCache(db: IDBDatabase, msgId: number): Promise<boolean> {
    const rec = await idbGet<{ deadline?: unknown }>(db, 'msg_plaintext', `exp:${msgId}`);
    if (!isPastDeadline(rec, Date.now())) return false;
    await forgetPayload(msgId);
    return true;
}

/** Drops every cached payload whose self-destruct deadline has passed (run at start-up). */
export async function purgeExpiredPayloads(): Promise<void> {
    const db = await open();
    const ids: number[] = await new Promise((res, rej) => {
        const out: number[] = [];
        const req = db.transaction('msg_plaintext', 'readonly').objectStore('msg_plaintext')
            .openCursor(IDBKeyRange.bound('exp:', 'exp:￿'));
        const now = Date.now();
        req.onsuccess = () => {
            const cur = req.result;
            if (!cur) { res(out); return; }
            if (isPastDeadline(cur.value as { deadline?: unknown }, now)) out.push(Number(String(cur.key).slice(4)));
            cur.continue();
        };
        req.onerror = () => rej(req.error);
    });
    for (const id of ids) if (Number.isSafeInteger(id)) await forgetPayload(id);
}

function decodeCached(rec: { json?: unknown } | null): V4Payload | null {
    if (!rec || typeof rec.json !== 'string') return null;
    const decoded = decodePayload(new TextEncoder().encode(rec.json));
    return decoded.ok ? decoded.payload : null;
}

/** The payload decrypted from exactly this message (`tag` = lib/v4/cacheTag messageTag). */
export async function loadPayload(msgId: number, tag: string): Promise<V4Payload | null> {
    const db = await open();
    if (await expiredInCache(db, msgId)) return null;
    return decodeCached(await idbGet<{ json?: unknown }>(db, 'msg_plaintext', `${msgId}:${tag}`));
}

/** The newest cached version of a message, only if its preview tag (chat, sender, content) matches. */
export async function loadLatestPayload(msgId: number, preview: string): Promise<V4Payload | null> {
    const db = await open();
    if (await expiredInCache(db, msgId)) return null;
    const rec = await idbGet<{ json?: unknown; preview?: unknown }>(db, 'msg_plaintext', `latest:${msgId}`);
    return rec && rec.preview === preview ? decodeCached(rec) : null;
}

/** Drops every cached version of a message (self-destruct): `latest:{id}` and each `{id}:{tag}`. */
export async function forgetPayload(msgId: number): Promise<void> {
    const db = await open();
    await idbDelete(db, 'msg_plaintext', `latest:${msgId}`);
    await idbDelete(db, 'msg_plaintext', `exp:${msgId}`);
    await new Promise<void>((res, rej) => {
        const req = db.transaction('msg_plaintext', 'readwrite').objectStore('msg_plaintext')
            .delete(IDBKeyRange.bound(`${msgId}:`, `${msgId}:￿`));
        req.onsuccess = () => res();
        req.onerror   = () => rej(req.error);
    });
}

/** Wipes every cache on this device ("log out and forget this device"). */
export async function clearAllCryptoState(): Promise<void> {
    const db = await open();
    await Promise.all(STORES.map((s) => idbClear(db, s)));
}

/**
 * Deletes what the removed v1/v2/v3 clients left in this browser: their IndexedDB
 * databases (raw or vault-wrapped identity keys, sender keys, caches) and the
 * localStorage vault secrets, device keys and device ids. Safe to call repeatedly.
 */
export async function purgeLegacyStorage(): Promise<void> {
    for (const name of ['messenger-e2e-v2', 'messenger-keys']) {
        await new Promise<void>((res) => {
            const req = indexedDB.deleteDatabase(name);
            req.onsuccess = req.onerror = req.onblocked = () => res();
        });
    }
    const legacy = /^(v2_vault_|e2e_vault_|v3_device_keys_|v3_device_)\d+$/;
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && legacy.test(key)) localStorage.removeItem(key);
    }
}
