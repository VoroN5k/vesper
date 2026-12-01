// Account keys (identity secret + history-key ring) at rest on this device (M2 design §2, §6).
//
// A per-user device KEK (AES-GCM, generated non-extractable, stored as the CryptoKey object
// itself) encrypts the account-key bytes:
//   kek:{userId}  → CryptoKey
//   ring:{userId} → { v: 1, iv: Uint8Array(12), ct: ArrayBuffer }, aad = "vesper-ring1" ‖ userId(8 BE)
//   dev:{userId}  → same shape, aad = "vesper-dev1" ‖ userId(8 BE),
//                   plaintext = deviceId(8 BE) ‖ dh_secret(32) ‖ spk_secret(32) ‖ spk_sig(64)
// An offline copy of IndexedDB is useless without this browser's KEK. It does NOT stop XSS:
// script in this origin can use the KEK to decrypt the record. loadRing decrypts the account
// keys into memory on every load, then keeps history keys as non-extractable CryptoKeys;
// exportAccountKeys also serves device approval and new Recovery blobs.
import type { WasmApi } from '../cryptoWorkerClient';
import type { DeviceKeys } from './deviceKeys';
import { be64, concat, utf8 } from './encoding';
import { importHistoryKey } from './historyEnvelope';

export interface KeyValueStore {
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
}

export interface LoadedRing {
    current: number;
    keys: Map<number, CryptoKey>;
}

interface RingRecord { v: 1; iv: Uint8Array; ct: ArrayBuffer }

const RECORD_VERSION = 1;
const AAD_PREFIX = utf8('vesper-ring1');
// Account-key layout (Rust AccountKeys): 0x01 ‖ identity_secret(64) ‖ count(2 BE) ‖ [version(4 BE) ‖ hk(32)] × n
const RING_COUNT_OFFSET = 65;
const ENTRIES_OFFSET = 67;
const ENTRY_LEN = 36;

const DEV_AAD_PREFIX = utf8('vesper-dev1');
const DEV_RECORD_LEN = 8 + 32 + 32 + 64;

const kekKey = (userId: number) => `kek:${userId}`;
const ringKey = (userId: number) => `ring:${userId}`;
const devKey = (userId: number) => `dev:${userId}`;
const aad = (userId: number) => concat(AAD_PREFIX, be64(userId)) as Uint8Array<ArrayBuffer>;
const devAad = (userId: number) => concat(DEV_AAD_PREFIX, be64(userId)) as Uint8Array<ArrayBuffer>;

function isRecord(v: unknown): v is RingRecord {
    const r = v as RingRecord | null;
    return !!r && r.v === RECORD_VERSION && r.iv instanceof Uint8Array && r.iv.length === 12 && r.ct instanceof ArrayBuffer;
}

export class KeyRingStore {
    /** One pending KEK creation per user, so concurrent first saves share one KEK. */
    private readonly kekCreation = new Map<number, Promise<CryptoKey>>();

    constructor(
        private readonly kv: KeyValueStore,
        /** Rust AccountKeys parser (wasm.accountKeysValidate): rejects malformed rings. */
        private readonly validate: (bytes: Uint8Array) => Promise<boolean>,
        /** Recomputes device public keys on load; needed only for device keys. */
        private readonly api?: Pick<WasmApi, 'keyAgreementPublicFromSecret'>,
    ) {}

    private async kek(userId: number, create: boolean): Promise<CryptoKey | null> {
        const existing = await this.kv.get(kekKey(userId));
        if (existing instanceof CryptoKey) return existing;
        if (!create) return null;
        let pending = this.kekCreation.get(userId);
        if (!pending) {
            pending = (async () => {
                const kek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
                await this.kv.put(kekKey(userId), kek);
                return kek;
            })();
            this.kekCreation.set(userId, pending);
            pending.finally(() => this.kekCreation.delete(userId)).catch(() => {});
        }
        return pending;
    }

    private async seal(userId: number, plaintext: Uint8Array, additionalData: Uint8Array<ArrayBuffer>): Promise<RingRecord> {
        const kek = (await this.kek(userId, true))!;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, kek, plaintext as Uint8Array<ArrayBuffer>);
        return { v: RECORD_VERSION, iv, ct };
    }

    private async open(userId: number, record: unknown, additionalData: Uint8Array<ArrayBuffer>): Promise<Uint8Array | null> {
        const kek = await this.kek(userId, false);
        if (!kek || !isRecord(record)) return null;
        try {
            return new Uint8Array(await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: record.iv as Uint8Array<ArrayBuffer>, additionalData }, kek, record.ct,
            ));
        } catch {
            return null;
        }
    }

    /** Encrypts and stores this device's X3DH keys (with its server id) under the KEK. */
    async saveDeviceKeys(userId: number, k: DeviceKeys): Promise<void> {
        if (k.dhSecret.length !== 32 || k.spkSecret.length !== 32 || k.spkSig.length !== 64) {
            throw new RangeError('invalid device key lengths');
        }
        const plain = concat(be64(k.deviceId), k.dhSecret, k.spkSecret, k.spkSig);
        try {
            await this.kv.put(devKey(userId), await this.seal(userId, plain, devAad(userId)));
        } finally {
            plain.fill(0);
        }
    }

    /** This device's keys, or null if absent or tampered. Callers wipe the secrets. */
    async loadDeviceKeys(userId: number): Promise<DeviceKeys | null> {
        if (!this.api) throw new Error('KeyRingStore: device keys need the crypto api');
        const plain = await this.open(userId, await this.kv.get(devKey(userId)), devAad(userId));
        if (!plain) return null;
        try {
            if (plain.length !== DEV_RECORD_LEN) return null;
            const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
            const deviceId = view.getUint32(0) * 2 ** 32 + view.getUint32(4);
            if (!Number.isSafeInteger(deviceId)) return null;
            const dhSecret = plain.slice(8, 40);
            const spkSecret = plain.slice(40, 72);
            const spkSig = plain.slice(72, 136);
            const [dh, spk] = await Promise.all([
                this.api.keyAgreementPublicFromSecret(dhSecret),
                this.api.keyAgreementPublicFromSecret(spkSecret),
            ]);
            return { deviceId, dhSecret, dhPub: dh.publicKey, spkSecret, spkPub: spk.publicKey, spkSig };
        } finally {
            plain.fill(0);
        }
    }

    /** Encrypts and stores the account keys; wipes `accountKeys`. */
    async saveAccountKeys(userId: number, accountKeys: Uint8Array): Promise<void> {
        try {
            if (!(await this.validate(accountKeys))) throw new Error('invalid account keys');
            await this.kv.put(ringKey(userId), await this.seal(userId, accountKeys, aad(userId)));
        } finally {
            accountKeys.fill(0);
        }
    }

    /** Raw account-key bytes, or null if absent or tampered. Callers wipe the result. */
    async exportAccountKeys(userId: number): Promise<Uint8Array | null> {
        const bytes = await this.open(userId, await this.kv.get(ringKey(userId)), aad(userId));
        if (!bytes) return null;
        if (!(await this.validate(bytes))) {
            bytes.fill(0);
            return null;
        }
        return bytes;
    }

    /** The history keys as non-extractable CryptoKeys; the highest version is current. */
    async loadRing(userId: number): Promise<LoadedRing | null> {
        const bytes = await this.exportAccountKeys(userId);
        if (!bytes) return null;
        try {
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const count = view.getUint16(RING_COUNT_OFFSET);
            const keys = new Map<number, CryptoKey>();
            for (let i = 0; i < count; i++) {
                const off = ENTRIES_OFFSET + i * ENTRY_LEN;
                const version = view.getUint32(off);
                keys.set(version, await importHistoryKey(bytes.slice(off + 4, off + ENTRY_LEN)));
            }
            return { current: Math.max(...keys.keys()), keys };
        } finally {
            bytes.fill(0);
        }
    }

    async forget(userId: number): Promise<void> {
        await this.kv.delete(ringKey(userId));
        await this.kv.delete(devKey(userId));
        await this.kv.delete(kekKey(userId));
    }
}

/** Test double: keeps values (including CryptoKey objects) as they are. */
export function memoryKeyValueStore(): KeyValueStore {
    const m = new Map<string, unknown>();
    return {
        get: async (k) => m.get(k),
        put: async (k, v) => { m.set(k, v); },
        delete: async (k) => { m.delete(k); },
    };
}

/** IndexedDB-backed store; CryptoKey objects survive structured cloning, raw bytes never leave the KEK. */
export function idbKeyValueStore(dbName = 'vesper-v4', storeName = 'keys'): KeyValueStore {
    const open = () => new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(storeName); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    const run = async <T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
        const db = await open();
        try {
            return await new Promise<T>((resolve, reject) => {
                const req = op(db.transaction(storeName, mode).objectStore(storeName));
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
        } finally {
            db.close();
        }
    };
    return {
        get: (k) => run('readonly', (s) => s.get(k)),
        put: async (k, v) => { await run('readwrite', (s) => s.put(v, k)); },
        delete: async (k) => { await run('readwrite', (s) => s.delete(k)); },
    };
}
