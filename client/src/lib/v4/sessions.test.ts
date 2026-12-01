import { describe, expect, it } from 'vitest';
import { wasmApi } from '../../test/wasm';
import { buildDeviceBundle, generateDeviceKeys, type DeviceKeys } from './deviceKeys';
import { unb64 } from './encoding';
import { DeviceSessions, memorySessionStore } from './sessions';

const api = wasmApi();
const AAD = new TextEncoder().encode('aad');
/** Low-level tests do not model users: every peer passes the identity check. */
const allowAll = async () => true;

async function device(deviceId: number) {
    const { keypair } = await api.generateSigningKeypair();
    const keys: DeviceKeys = { ...(await generateDeviceKeys(api, keypair.slice(0, 32))), deviceId };
    return { keys, bundle: buildDeviceBundle(keypair.slice(32, 64), keys) };
}

async function pair(aId = 1, bId = 2) {
    const a = await device(aId);
    const b = await device(bId);
    const bundles = new Map([[aId, a.bundle], [bId, b.bundle]]);
    const make = (me: DeviceKeys) => new DeviceSessions({ api, store: memorySessionStore(), me, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll });
    return { A: make(a.keys), B: make(b.keys), aId, bId, bundles };
}

const msg = (n: number) => new Uint8Array(32).fill(n);
const flags = (envelope: string) => unb64(envelope)![0];

async function open(s: DeviceSessions, from: number, env: string, aad = AAD) {
    const r = await s.decrypt(from, env, aad);
    if (!r) return null;
    await r.commit();
    return Array.from(r.mk);
}

describe('DeviceSessions', () => {
    it('first message carries init, decrypts, later messages too', async () => {
        const { A, B, aId, bId } = await pair();
        const e1 = await A.encrypt(bId, msg(1), AAD);
        expect(flags(e1)).toBe(1);
        expect(await open(B, aId, e1)).toEqual(Array.from(msg(1)));
        expect(await open(B, aId, await A.encrypt(bId, msg(2), AAD))).toEqual(Array.from(msg(2)));
        expect(await open(A, bId, await B.encrypt(aId, msg(3), AAD))).toEqual(Array.from(msg(3)));
    });

    it('init repeats until the peer replies, then stops', async () => {
        const { A, B, aId, bId } = await pair();
        const e1 = await A.encrypt(bId, msg(1), AAD);
        const e2 = await A.encrypt(bId, msg(2), AAD);
        expect([flags(e1), flags(e2)]).toEqual([1, 1]);
        await open(B, aId, e1);
        await open(B, aId, e2);
        expect(await open(A, bId, await B.encrypt(aId, msg(3), AAD))).not.toBeNull();
        expect(flags(await A.encrypt(bId, msg(4), AAD))).toBe(0);
    });

    it('a lost first message does not break the next', async () => {
        const { A, B, aId, bId } = await pair();
        await A.encrypt(bId, msg(1), AAD);           // never delivered
        const e2 = await A.encrypt(bId, msg(2), AAD);
        expect(await open(B, aId, e2)).toEqual(Array.from(msg(2)));
    });

    it('wrong aad ⇒ null and nothing committed', async () => {
        const { A, B, aId, bId } = await pair();
        const e1 = await A.encrypt(bId, msg(1), AAD);
        expect(await B.decrypt(aId, e1, new TextEncoder().encode('other'))).toBeNull();
        expect(await open(B, aId, e1)).toEqual(Array.from(msg(1)));
    });

    it('an uncommitted decrypt leaves the session as it was', async () => {
        const { A, B, aId, bId } = await pair();
        const e1 = await A.encrypt(bId, msg(1), AAD);
        const r = await B.decrypt(aId, e1, AAD);       // content failed to verify: no commit
        expect(r).not.toBeNull();
        expect(await open(B, aId, e1)).toEqual(Array.from(msg(1)));
    });

    it('simultaneous initiation converges', async () => {
        const { A, B, aId, bId } = await pair(1, 2);
        const fromA = await A.encrypt(bId, msg(1), AAD);
        const fromB = await B.encrypt(aId, msg(2), AAD);
        // the lower device id keeps the initiator role: A rejects B's init, B adopts A's
        expect(await open(A, bId, fromB)).toBeNull();
        expect(await open(B, aId, fromA)).toEqual(Array.from(msg(1)));
        expect(await open(A, bId, await B.encrypt(aId, msg(3), AAD))).toEqual(Array.from(msg(3)));
        expect(await open(B, aId, await A.encrypt(bId, msg(4), AAD))).toEqual(Array.from(msg(4)));
    });

    it('a peer that lost its state can start over', async () => {
        const { A, B, aId, bId, bundles } = await pair();
        await open(B, aId, await A.encrypt(bId, msg(1), AAD));
        await open(A, bId, await B.encrypt(aId, msg(2), AAD));
        // A forgets everything (same device keys, fresh store) and initiates again
        const a2 = new DeviceSessions({ api, store: memorySessionStore(), me: (A as unknown as { deps: { me: DeviceKeys } }).deps.me, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll });
        expect(await open(B, aId, await a2.encrypt(bId, msg(5), AAD))).toEqual(Array.from(msg(5)));
    });

    // Review fix (Critical): re-reading an old init-bearing envelope must not rebuild the session.
    it('re-reading a consumed first message does not reset an established session', async () => {
        const { A, B, aId, bId } = await pair();
        const m1 = await A.encrypt(bId, msg(1), AAD);
        await open(B, aId, m1);
        await open(A, bId, await B.encrypt(aId, msg(2), AAD));
        await open(B, aId, await A.encrypt(bId, msg(3), AAD));
        expect(await open(B, aId, m1)).toBeNull();        // cache gone, DR key consumed: no rebuild
        expect(await open(A, bId, await B.encrypt(aId, msg(4), AAD))).toEqual(Array.from(msg(4)));
        expect(await open(B, aId, await A.encrypt(bId, msg(5), AAD))).toEqual(Array.from(msg(5)));
    });

    it('re-reading the losing init after simultaneous initiation does not break the pair', async () => {
        const { A, B, aId, bId } = await pair(1, 2);
        const fromA = await A.encrypt(bId, msg(1), AAD);
        const fromB = await B.encrypt(aId, msg(2), AAD);
        expect(await open(A, bId, fromB)).toBeNull();
        await open(B, aId, fromA);
        await open(A, bId, await B.encrypt(aId, msg(3), AAD));
        expect(await open(A, bId, fromB)).toBeNull();      // reload re-reads the rejected message
        expect(await open(A, bId, await B.encrypt(aId, msg(4), AAD))).toEqual(Array.from(msg(4)));
        expect(await open(B, aId, await A.encrypt(bId, msg(5), AAD))).toEqual(Array.from(msg(5)));
    });

    // Review fix (Important): two tabs share IndexedDB; without a cross-tab lock both would
    // encrypt at the same ratchet step (AES-GCM key and nonce reuse).
    it('two tabs of one device never encrypt at the same ratchet step', async () => {
        const a = await device(1);
        const b = await device(2);
        const bundles = new Map([[1, a.bundle], [2, b.bundle]]);
        const tails = new Map<string, Promise<unknown>>();
        const locks = {
            request<T>(name: string, cb: () => Promise<T>): Promise<T> {
                const run = (tails.get(name) ?? Promise.resolve()).then(cb, cb);
                tails.set(name, run.catch(() => undefined));
                return run;
            },
        };
        const shared = memorySessionStore();
        const tab = () => new DeviceSessions({ api, store: shared, me: a.keys, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll, locks: process.env.NO_LOCKS ? undefined : locks });
        const B = new DeviceSessions({ api, store: memorySessionStore(), me: b.keys, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll });
        const tab1 = tab();
        const tab2 = tab();
        await open(B, 1, await tab1.encrypt(2, msg(1), AAD));
        await open(tab1, 2, await B.encrypt(1, msg(2), AAD));
        const [e3, e4] = await Promise.all([tab1.encrypt(2, msg(3), AAD), tab2.encrypt(2, msg(4), AAD)]);
        expect(await open(B, 1, e3)).toEqual(Array.from(msg(3)));
        expect(await open(B, 1, e4)).toEqual(Array.from(msg(4)));
    });

    it('refuses a bundle whose SPK signature does not verify', async () => {
        const { A, bId, bundles } = await pair();
        const bad = bundles.get(bId)!.slice();
        bad[100] ^= 1;
        bundles.set(bId, bad);
        await expect(A.encrypt(bId, msg(1), AAD)).rejects.toThrow();
        bundles.set(bId, bad.slice(0, 100));
        await expect(A.encrypt(bId, msg(1), AAD)).rejects.toThrow();
    });

    it('garbage or truncated envelopes ⇒ null', async () => {
        const { A, B, aId, bId } = await pair();
        const e1 = await A.encrypt(bId, msg(1), AAD);
        for (const env of ['', 'not base64!', btoa('\u0001short'), e1.slice(0, 20)]) {
            expect(await B.decrypt(aId, env, AAD)).toBeNull();
        }
        expect(await open(B, aId, e1)).not.toBeNull();
    });

    it('out-of-order delivery within MAX_SKIP', async () => {
        const { A, B, aId, bId } = await pair();
        await open(B, aId, await A.encrypt(bId, msg(1), AAD));
        await open(A, bId, await B.encrypt(aId, msg(2), AAD));
        const e3 = await A.encrypt(bId, msg(3), AAD);
        const e4 = await A.encrypt(bId, msg(4), AAD);
        expect(await open(B, aId, e4)).toEqual(Array.from(msg(4)));
        expect(await open(B, aId, e3)).toEqual(Array.from(msg(3)));
    });
});

describe('DeviceSessions repair (plan 5c)', () => {
    async function pairWithClock(aId: number, bId: number) {
        const a = await device(aId);
        const b = await device(bId);
        const bundles = new Map([[aId, a.bundle], [bId, b.bundle]]);
        const clock = { t: 1_000_000 };
        const make = (me: DeviceKeys) => {
            const store = memorySessionStore();
            const s = new DeviceSessions({ api, store, me, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll, now: () => clock.t });
            return { s, store };
        };
        return { A: make(a.keys), B: make(b.keys), aId, bId, clock };
    }

    /** A and B have an established session (both sides heard from each other). */
    async function established(aId: number, bId: number) {
        const p = await pairWithClock(aId, bId);
        expect(await open(p.B.s, aId, await p.A.s.encrypt(bId, msg(1), AAD))).not.toBeNull();
        expect(await open(p.A.s, bId, await p.B.s.encrypt(aId, msg(2), AAD))).not.toBeNull();
        return p;
    }

    it('after markBroken the next encrypt carries a fresh init and the peer adopts it', async () => {
        const { A, B, aId, bId } = await established(1, 2);
        expect(await B.s.markBroken(aId)).toBe(true);
        const e = await B.s.encrypt(aId, msg(3), AAD);
        expect(flags(e)).toBe(1);
        expect(await open(A.s, bId, e)).toEqual(Array.from(msg(3)));
        expect(await open(B.s, aId, await A.s.encrypt(bId, msg(4), AAD))).toEqual(Array.from(msg(4)));
    });

    it('markBroken is limited to once per 10 minutes', async () => {
        const { B, aId, clock } = await established(1, 2);
        expect(await B.s.markBroken(aId)).toBe(true);
        await B.s.encrypt(aId, msg(3), AAD);
        expect(await B.s.markBroken(aId)).toBe(false);
        expect(await B.store.load(`s:2:${aId}`)).not.toBeNull();
        clock.t += 10 * 60 * 1000 + 1;
        expect(await B.s.markBroken(aId)).toBe(true);
    });

    it('restart makes the next envelope carry an init that opens on a peer without a session', async () => {
        const { A, B, aId, bId } = await established(1, 2);
        await A.store.delete(`s:1:${bId}`);               // requester wiped its side
        expect(await B.s.restart(aId)).toBe(true);
        const e = await B.s.encrypt(aId, msg(5), AAD);
        expect(flags(e)).toBe(1);
        expect(await open(A.s, bId, e)).toEqual(Array.from(msg(5)));
    });

    it('restart is limited to once per 10 minutes', async () => {
        const { B, aId, clock } = await established(1, 2);
        expect(await B.s.restart(aId)).toBe(true);
        expect(await B.s.restart(aId)).toBe(false);
        clock.t += 10 * 60 * 1000 + 1;
        expect(await B.s.restart(aId)).toBe(true);
    });

    it('adopts a repair init despite the lower-id rule', async () => {
        // requester A (id 1) wiped its state and started its own session to B (pendingInit);
        // answerer B (id 2) restarts and answers with its own init.
        const { A, B, aId, bId } = await established(1, 2);
        await A.store.delete(`s:1:${bId}`);
        await A.s.encrypt(bId, msg(6), AAD);                // A now has a pendingInit (never delivered)
        await B.s.restart(aId);
        const answer = await B.s.encrypt(aId, msg(7), AAD);
        expect(await A.s.decrypt(bId, answer, AAD)).toBeNull();
        const r = await A.s.decrypt(bId, answer, AAD, { adoptInit: true });
        expect(r && Array.from(r.mk)).toEqual(Array.from(msg(7)));
        await r!.commit();
        expect(await open(B.s, aId, await A.s.encrypt(bId, msg(8), AAD))).toEqual(Array.from(msg(8)));
    });

    it('adoptInit never accepts a seen ek', async () => {
        const { A, B, aId, bId } = await pairWithClock(1, 2);
        const e1 = await B.s.encrypt(aId, msg(1), AAD);
        expect(await open(A.s, bId, e1)).not.toBeNull();
        expect(await A.s.decrypt(bId, e1, AAD, { adoptInit: true })).toBeNull();
    });

    for (const [aId, bId] of [[1, 2], [2, 1]]) {
        it(`both sides wiped: the pair converges within one round trip (A=${aId}, B=${bId})`, async () => {
            const { A, B } = await established(aId, bId);
            await A.store.delete(`s:${aId}:${bId}`);
            await B.store.delete(`s:${bId}:${aId}`);
            const fromA = await A.s.encrypt(bId, msg(1), AAD);
            const fromB = await B.s.encrypt(aId, msg(2), AAD);
            await open(B.s, aId, fromA);
            await open(A.s, bId, fromB);
            const a2 = await A.s.encrypt(bId, msg(3), AAD);
            const b2 = await B.s.encrypt(aId, msg(4), AAD);
            expect(await open(B.s, aId, a2)).toEqual(Array.from(msg(3)));
            expect(await open(A.s, bId, b2)).toEqual(Array.from(msg(4)));
        });
    }
});

describe('DeviceSessions review fixes (plan 5c final review)', () => {
    async function world2(aId = 1, bId = 2) {
        const a = await device(aId);
        const b = await device(bId);
        const bundles = new Map([[aId, a.bundle], [bId, b.bundle]]);
        const clock = { t: 1_000_000 };
        const make = (me: DeviceKeys, store = memorySessionStore()) => ({
            s: new DeviceSessions({ api, store, me, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll, now: () => clock.t }),
            store,
        });
        return { a, b, A: make(a.keys), B: make(b.keys), aId, bId, bundles, clock, make };
    }

    it('initiate refuses a bundle whose identity differs from the pinned one', async () => {
        const w = await world2();
        expect(await open(w.B.s, w.aId, await w.A.s.encrypt(w.bId, msg(1), AAD))).not.toBeNull();   // A pins B
        const evil = await device(w.bId);
        w.bundles.set(w.bId, evil.bundle);
        await w.A.store.delete(`s:${w.aId}:${w.bId}`);
        await expect(w.A.s.encrypt(w.bId, msg(2), AAD)).rejects.toThrow(/identity/);
    });

    it('restart refuses a substituted bundle and keeps the session', async () => {
        const w = await world2();
        expect(await open(w.B.s, w.aId, await w.A.s.encrypt(w.bId, msg(1), AAD))).not.toBeNull();
        expect(await open(w.A.s, w.bId, await w.B.s.encrypt(w.aId, msg(2), AAD))).not.toBeNull();
        const evil = await device(w.bId);
        w.bundles.set(w.bId, evil.bundle);
        await expect(w.A.s.restart(w.bId)).rejects.toThrow(/identity/);
        expect(await open(w.B.s, w.aId, await w.A.s.encrypt(w.bId, msg(3), AAD))).toEqual(Array.from(msg(3)));
    });

    it('receiving refuses an init whose identity key differs from the pin', async () => {
        const w = await world2();
        expect(await open(w.B.s, w.aId, await w.A.s.encrypt(w.bId, msg(1), AAD))).not.toBeNull();   // B pins A's ik
        // a server-made device pretending to be A starts a session to B
        const evil = await device(w.aId);
        const E = new DeviceSessions({ api, store: memorySessionStore(), me: evil.keys, bundleOf: async (id) => w.bundles.get(id) ?? null, verifyPeer: allowAll });
        const forged = await E.encrypt(w.bId, msg(9), AAD);
        expect(await w.B.s.decryptDetailed(w.aId, forged, AAD, { adoptInit: true })).toEqual({ fail: 'identity' });
    });

    it('restart does not use up its slot when the bundle cannot be fetched', async () => {
        const w = await world2();
        w.bundles.delete(w.bId);
        await expect(w.A.s.restart(w.bId)).rejects.toThrow();
        w.bundles.set(w.bId, w.b.bundle);
        expect(await w.A.s.restart(w.bId)).toBe(true);
    });

    it('the markBroken limit survives a reload (new instance, same store)', async () => {
        const w = await world2();
        expect(await w.B.s.markBroken(w.aId)).toBe(true);
        const reloaded = w.make(w.b.keys, w.B.store);
        expect(await reloaded.s.markBroken(w.aId)).toBe(false);
    });

    it('decryptDetailed reports why an envelope did not open', async () => {
        const w = await world2(1, 2);
        const e1 = await w.A.s.encrypt(w.bId, msg(1), AAD);
        expect(await open(w.B.s, w.aId, e1)).not.toBeNull();
        expect(await w.B.s.decryptDetailed(w.aId, e1, AAD)).toEqual({ fail: 'seen' });          // re-read of a spent init
        const reply = await w.B.s.encrypt(w.aId, msg(2), AAD);
        expect(await open(w.A.s, w.bId, reply)).not.toBeNull();
        const e3 = await w.A.s.encrypt(w.bId, msg(3), AAD);                                   // no init any more
        await w.B.store.delete(`s:${w.bId}:${w.aId}`);
        expect(await w.B.s.decryptDetailed(w.aId, e3, AAD)).toEqual({ fail: 'no_session' });
        // lower-id rule: A (1) has its own pending init and rejects B's
        const x = await world2(1, 2);
        await x.A.s.encrypt(x.bId, msg(1), AAD);
        const fromB = await x.B.s.encrypt(x.aId, msg(2), AAD);
        expect(await x.A.s.decryptDetailed(x.bId, fromB, AAD)).toEqual({ fail: 'rejected' });
    });

    // QA S1: an init is adopted only from a device the directory vouches for.
    describe('peer verification (QA S1)', () => {
        it('an init the verifier refuses fails with identity and saves nothing', async () => {
            const a = await device(1);
            const b = await device(2);
            const bundles = new Map([[1, a.bundle], [2, b.bundle]]);
            const A = new DeviceSessions({ api, store: memorySessionStore(), me: a.keys, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll });
            let allow = false;
            const store = memorySessionStore();
            const B = new DeviceSessions({ api, store, me: b.keys, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: async () => allow });
            const e1 = await A.encrypt(2, msg(1), AAD);
            expect(await B.decryptDetailed(1, e1, AAD, { senderUserId: 5 })).toEqual({ fail: 'identity' });
            allow = true;
            const r = await B.decryptDetailed(1, e1, AAD, { senderUserId: 5 });
            expect('mk' in r && Array.from(r.mk)).toEqual(Array.from(msg(1)));
        });

        it('the verifier gets the peer device, the sender user and the init identity key', async () => {
            const a = await device(1);
            const b = await device(2);
            const bundles = new Map([[1, a.bundle], [2, b.bundle]]);
            const A = new DeviceSessions({ api, store: memorySessionStore(), me: a.keys, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll });
            const seen: Array<[number, number | undefined, number[]]> = [];
            const B = new DeviceSessions({
                api, store: memorySessionStore(), me: b.keys, bundleOf: async (id) => bundles.get(id) ?? null,
                verifyPeer: async (peer, user, dh) => { seen.push([peer, user, Array.from(dh)]); return true; },
            });
            const r = await B.decryptDetailed(1, await A.encrypt(2, msg(1), AAD), AAD, { senderUserId: 5 });
            if ('mk' in r) await r.commit();
            expect(seen).toEqual([[1, 5, Array.from(a.bundle.slice(32, 64))]]);
            // an established session does not ask again
            const r2 = await B.decryptDetailed(1, await A.encrypt(2, msg(2), AAD), AAD, { senderUserId: 5 });
            expect('mk' in r2).toBe(true);
            expect(seen.length).toBe(1);
        });
    });

    // QA S1 final review C1: a bundle that splices another DH key onto a device's SPK and
    // signature must never be used, whichever side starts the session.
    describe('spliced bundles (QA S1 C1)', () => {
        it('initiate refuses a bundle whose DH key is not signed', async () => {
            const { A, bundles, bId } = await pair();
            const spliced = bundles.get(bId)!.slice();
            spliced.set((await device(9)).keys.dhPub, 32);
            bundles.set(bId, spliced);
            await expect(A.encrypt(bId, msg(1), AAD)).rejects.toThrow();
        });

        it('an init from a device with a spliced bundle fails with identity even if vouched for', async () => {
            const a = await device(1);
            const b = await device(2);
            const attacker = await device(3);
            const spliced = b.bundle.slice();                    // b's identity, SPK and signature …
            spliced.set(attacker.keys.dhPub, 32);                // … with the attacker's DH key
            const bundles = new Map([[1, a.bundle], [3, spliced]]);
            const E = new DeviceSessions({ api, store: memorySessionStore(), me: attacker.keys, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll });
            const A = new DeviceSessions({ api, store: memorySessionStore(), me: a.keys, bundleOf: async (id) => bundles.get(id) ?? null, verifyPeer: allowAll });
            const env = await E.encrypt(1, msg(1), AAD);
            expect(await A.decryptDetailed(3, env, AAD, { senderUserId: 2 })).toEqual({ fail: 'identity' });
        });
    });
});

