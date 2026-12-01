import { describe, expect, it } from 'vitest';
import { loadWasm, wasmApi } from '../../test/wasm';
import { KeyRingStore, memoryKeyValueStore } from './keyRingStore';
import { buildDeviceBundle, deviceSigningMessage, generateDeviceKeys, type DeviceKeys } from './deviceKeys';
import { bytesToHex } from './encoding';

const w = loadWasm();
const api = wasmApi();
const validate = async (bytes: Uint8Array) => w.accountKeysValidate(bytes);

function accountKeys(): Uint8Array {
    return w.accountKeysBuild(new Uint8Array(64).fill(3), new Uint32Array([1]), new Uint8Array(32).fill(1));
}

function store() {
    const kv = memoryKeyValueStore();
    return { kv, store: new KeyRingStore(kv, validate, api) };
}

async function identity() {
    const { keypair } = await api.generateSigningKeypair();
    return { seed: keypair.slice(0, 32), pub: keypair.slice(32, 64) };
}

describe('device keys', () => {
    it('bundle verifies like the server', async () => {
        const id = await identity();
        const k = await generateDeviceKeys(api, id.seed);
        expect(k.deviceId).toBe(0);
        const bundle = buildDeviceBundle(id.pub, k);
        expect(bundle.length).toBe(161);
        expect(Array.from(bundle.slice(0, 32))).toEqual(Array.from(id.pub));
        expect(Array.from(bundle.slice(32, 64))).toEqual(Array.from(k.dhPub));
        expect(bundle[160]).toBe(0);
        // QA S1 final review C1: the identity signs the DH key and the SPK together.
        expect(w.verifySignature(bundle.slice(0, 32), deviceSigningMessage(bundle.slice(32, 64), bundle.slice(64, 96)), bundle.slice(96, 160))).toBe(true);
        expect(w.verifySignature(bundle.slice(0, 32), bundle.slice(64, 96), bundle.slice(96, 160))).toBe(false);
    });

    it('device signing message known answer (shared with Rust and the server)', () => {
        const hex = bytesToHex(deviceSigningMessage(new Uint8Array(32).fill(1), new Uint8Array(32).fill(2)));
        expect(hex).toBe('7665737065722d64657669636531' + '01'.repeat(32) + '02'.repeat(32));
    });

    it('device keys round-trip through the store', async () => {
        const id = await identity();
        const { store: s } = store();
        const k: DeviceKeys = { ...(await generateDeviceKeys(api, id.seed)), deviceId: 77 };
        await s.saveDeviceKeys(42, k);
        const loaded = await s.loadDeviceKeys(42);
        expect(loaded?.deviceId).toBe(77);
        for (const f of ['dhSecret', 'dhPub', 'spkSecret', 'spkPub', 'spkSig'] as const) {
            expect(Array.from(loaded![f])).toEqual(Array.from(k[f]));
        }
    });

    it('stores no raw device key bytes', async () => {
        const id = await identity();
        const { kv, store: s } = store();
        const k = await generateDeviceKeys(api, id.seed);
        await s.saveDeviceKeys(42, { ...k, deviceId: 5 });
        const rec = (await kv.get('dev:42')) as { ct: ArrayBuffer };
        const raw = new Uint8Array(rec.ct);
        const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
        expect(hex(raw)).not.toContain(hex(k.dhSecret));
    });

    it("device record copied to another user's slot is rejected", async () => {
        const id = await identity();
        const { kv, store: s } = store();
        await s.saveDeviceKeys(42, { ...(await generateDeviceKeys(api, id.seed)), deviceId: 1 });
        await s.saveDeviceKeys(43, { ...(await generateDeviceKeys(api, id.seed)), deviceId: 2 });
        await kv.put('dev:43', await kv.get('dev:42'));
        expect(await s.loadDeviceKeys(43)).toBeNull();
    });

    it('tampered device record → null', async () => {
        const id = await identity();
        const { kv, store: s } = store();
        await s.saveDeviceKeys(42, { ...(await generateDeviceKeys(api, id.seed)), deviceId: 1 });
        const rec = (await kv.get('dev:42')) as { v: 1; iv: Uint8Array; ct: ArrayBuffer };
        const ct = new Uint8Array(rec.ct.slice(0));
        ct[0] ^= 1;
        await kv.put('dev:42', { ...rec, ct: ct.buffer });
        expect(await s.loadDeviceKeys(42)).toBeNull();
        await kv.put('dev:42', { v: 2, iv: rec.iv, ct: rec.ct });
        expect(await s.loadDeviceKeys(42)).toBeNull();
    });

    it('concurrent first saves share one KEK', async () => {
        const id = await identity();
        const { store: s } = store();
        const k = await generateDeviceKeys(api, id.seed);
        await Promise.all([s.saveAccountKeys(42, accountKeys()), s.saveDeviceKeys(42, { ...k, deviceId: 9 })]);
        expect(await s.loadRing(42)).not.toBeNull();
        expect((await s.loadDeviceKeys(42))?.deviceId).toBe(9);
    });

    it('forget removes ring, device keys and KEK', async () => {
        const id = await identity();
        const { kv, store: s } = store();
        await s.saveAccountKeys(42, accountKeys());
        await s.saveDeviceKeys(42, { ...(await generateDeviceKeys(api, id.seed)), deviceId: 1 });
        await s.forget(42);
        for (const key of ['ring:42', 'dev:42', 'kek:42']) expect(await kv.get(key)).toBeUndefined();
        expect(await s.loadDeviceKeys(42)).toBeNull();
    });
});
