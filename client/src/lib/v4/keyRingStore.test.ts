import { describe, expect, it } from 'vitest';
import { loadWasm } from '../../test/wasm';
import { KeyRingStore, memoryKeyValueStore, type KeyValueStore } from './keyRingStore';

const w = loadWasm();
const validate = async (bytes: Uint8Array) => w.accountKeysValidate(bytes);

function accountKeys(versions: number[]): Uint8Array {
    const keys = new Uint8Array(32 * versions.length);
    versions.forEach((v, i) => keys.fill(v, i * 32, i * 32 + 32));
    return w.accountKeysBuild(new Uint8Array(64).fill(3), new Uint32Array(versions), keys);
}

function setup() {
    const kv = memoryKeyValueStore();
    return { kv, store: new KeyRingStore(kv, validate) };
}

describe('KeyRingStore', () => {
    it('saves and loads the ring with the highest version as current', async () => {
        const { store } = setup();
        await store.saveAccountKeys(42, accountKeys([1, 3, 2]));
        const ring = await store.loadRing(42);
        expect(ring?.current).toBe(3);
        expect([...ring!.keys.keys()].sort()).toEqual([1, 2, 3]);
        for (const k of ring!.keys.values()) expect(k.extractable).toBe(false);
    });

    it('exports the exact account-key bytes for approval and recovery', async () => {
        const { store } = setup();
        const bytes = accountKeys([1]);
        await store.saveAccountKeys(42, bytes.slice());
        expect(Array.from((await store.exportAccountKeys(42))!)).toEqual(Array.from(bytes));
    });

    it('stores the device KEK as a non-extractable key and no raw key bytes', async () => {
        const { kv, store } = setup();
        await store.saveAccountKeys(42, accountKeys([1]));
        const kek = await kv.get('kek:42');
        expect(kek).toBeInstanceOf(CryptoKey);
        expect((kek as CryptoKey).extractable).toBe(false);
        const rec = await kv.get('ring:42') as { v: number; iv: Uint8Array; ct: ArrayBuffer };
        expect(rec.v).toBe(1);
        // The plaintext identity secret (0x03 × 64) must not appear in the stored record.
        const ct = new Uint8Array(rec.ct);
        expect(ct.some((_, i) => ct.slice(i, i + 8).every((b) => b === 3))).toBe(false);
    });

    it('returns null for another user, a tampered record or a record moved between users', async () => {
        const { kv, store } = setup();
        await store.saveAccountKeys(42, accountKeys([1]));
        expect(await store.loadRing(43)).toBeNull();

        const rec = await kv.get('ring:42') as { v: number; iv: Uint8Array; ct: ArrayBuffer };
        const tampered = new Uint8Array(rec.ct).slice(); tampered[0] ^= 1;
        const kv2: KeyValueStore = memoryKeyValueStore();
        await kv2.put('kek:42', await kv.get('kek:42'));
        await kv2.put('ring:42', { ...rec, ct: tampered.buffer });
        expect(await new KeyRingStore(kv2, validate).loadRing(42)).toBeNull();

        // Same KEK and record under user 43: the AAD binds the record to user 42.
        const kv3 = memoryKeyValueStore();
        await kv3.put('kek:43', await kv.get('kek:42'));
        await kv3.put('ring:43', rec);
        expect(await new KeyRingStore(kv3, validate).loadRing(43)).toBeNull();
    });

    it('forget removes the key ring and the KEK', async () => {
        const { kv, store } = setup();
        await store.saveAccountKeys(42, accountKeys([1]));
        await store.forget(42);
        expect(await kv.get('kek:42')).toBeUndefined();
        expect(await kv.get('ring:42')).toBeUndefined();
        expect(await store.loadRing(42)).toBeNull();
    });

    it('rejects bytes the account-key validator rejects', async () => {
        const { store } = setup();
        await expect(store.saveAccountKeys(42, new Uint8Array([1, 2, 3]))).rejects.toThrow();
    });
});
