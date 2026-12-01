import { describe, expect, it } from 'vitest';
import { wasmApi } from '../../test/wasm';
import { type Binding, newClientMsgId } from './binding';
import { b64, unb64 } from './encoding';
import { importHistoryKey } from './historyEnvelope';
import {
    decryptMessage, dmEnvelopeAad, encryptDirect, encryptGroup, groupDistributionAad, type V4Deps,
} from './messageCrypto';
import type { V4Payload } from './payload';

const api = wasmApi();
const text: V4Payload = { v: 1, t: 'text', body: 'hi bob' };

/** A real Double Ratchet pair (alice → bob device 20) from the WASM. */
async function drPair() {
    const sk = crypto.getRandomValues(new Uint8Array(32));
    const { keypair } = await api.generateKeyAgreementKeypair();
    let alice = (await api.ratchetInitSender(sk.slice(), keypair.slice(32))).sessionBytes;
    let bob = (await api.ratchetInitReceiver(sk.slice(), keypair.slice(0, 32))).sessionBytes;
    return {
        drEncrypt: async (_device: number, plaintext: Uint8Array, aad: Uint8Array) => {
            const r = await api.ratchetEncrypt(alice, plaintext, aad);
            alice = r.newSessionBytes;
            return b64(r.ciphertext);
        },
        // Two-phase like the real wiring must be: the new session is saved only on commit.
        drDecrypt: async (_device: number, envelope: string, aad: Uint8Array) => {
            try {
                const r = await api.ratchetDecrypt(bob, unb64(envelope)!, aad);
                return { mk: r.plaintext, commit: async () => { bob = r.newSessionBytes; } };
            } catch {
                return null;
            }
        },
    };
}

async function ring(userId: number) {
    const keys = new Map<number, CryptoKey>([[1, await importHistoryKey(crypto.getRandomValues(new Uint8Array(32)))]]);
    return { userId, current: 1, keys };
}

function binding(over: Partial<Binding> = {}): Binding {
    return { conversationId: 7, senderUserId: 1, senderDeviceId: 10, clientMsgId: newClientMsgId(), editSeq: 0, ...over };
}

async function aliceAndBob() {
    const dr = await drPair();
    const alice: V4Deps = { wasm: api, ...dr, ring: await ring(1) };
    const bob: V4Deps = { wasm: api, ...dr, ring: await ring(2) };
    return { alice, bob };
}

describe('v4 message crypto', () => {
    it('direct round-trip via the device envelope, then via the history envelope', async () => {
        const { alice, bob } = await aliceAndBob();
        const b = binding();
        const sent = await encryptDirect(alice, b, text, [20]);
        expect(sent.content.startsWith('v4:')).toBe(true);
        expect(sent.failedDevices).toEqual([]);

        const viaDevice = await decryptMessage(bob, { content: sent.content, binding: b, historyEnvelope: null, envelope: sent.envelopes[0].ciphertext });
        expect(viaDevice).toMatchObject({ ok: true, payload: text, source: 'device' });

        // The sender's own history envelope opens it on any of alice's devices.
        const viaHistory = await decryptMessage(alice, { content: sent.content, binding: b, historyEnvelope: sent.historyEnvelope });
        expect(viaHistory).toMatchObject({ ok: true, payload: text, source: 'history' });
    });

    // Plan 5a decision: device/group key first, so the ratchet stays in step; history is the fallback.
    it('reads the device envelope before the history envelope, and falls back to history', async () => {
        const { alice } = await aliceAndBob();
        const dr = await drPair();
        const bobRing = await ring(2);
        let drCalls = 0;
        const bob: V4Deps = { wasm: api, ...dr, drDecrypt: async (d, e, a) => { drCalls++; return dr.drDecrypt(d, e, a); }, ring: bobRing };
        const sender: V4Deps = { ...alice, drEncrypt: dr.drEncrypt, ring: bobRing }; // history envelope readable by bob
        const b = binding();
        const sent = await encryptDirect(sender, b, text, [20]);
        const msg = { content: sent.content, binding: b, historyEnvelope: sent.historyEnvelope, envelope: sent.envelopes[0].ciphertext };

        expect(await decryptMessage(bob, msg)).toMatchObject({ ok: true, source: 'device' });
        expect(drCalls).toBe(1);
        // the DR key is consumed now: the second read falls back to the history envelope
        expect(await decryptMessage(bob, msg)).toMatchObject({ ok: true, source: 'history' });
    });

    it('a valid envelope with bad content does not use up the ratchet key', async () => {
        // Review fix: a malicious server pairing the right envelope with wrong content must
        // not make the message permanently unreadable on this device.
        const { alice, bob } = await aliceAndBob();
        const b = binding();
        const sent = await encryptDirect(alice, b, text, [20]);
        const envelope = sent.envelopes[0].ciphertext;
        const other = await encryptDirect(alice, binding(), text, []);

        // The DM envelope AAD includes the content hash, so the pairing already fails at DR.
        const bad = await decryptMessage(bob, { content: other.content, binding: b, historyEnvelope: null, envelope });
        expect(bad).toMatchObject({ ok: false, reason: 'no_key' });
        const good = await decryptMessage(bob, { content: sent.content, binding: b, historyEnvelope: null, envelope });
        expect(good).toMatchObject({ ok: true, payload: text, source: 'device' });
    });

    it('rejects an envelope moved to another message', async () => {
        const { alice, bob } = await aliceAndBob();
        const b = binding();
        const sent = await encryptDirect(alice, b, text, [20]);
        const res = await decryptMessage(bob, {
            content: sent.content, binding: { ...b, clientMsgId: newClientMsgId() }, historyEnvelope: null,
            envelope: sent.envelopes[0].ciphertext,
        });
        expect(res).toMatchObject({ ok: false, reason: 'no_key' });
    });

    it('rejects content moved to another conversation', async () => {
        const { alice } = await aliceAndBob();
        const b = binding();
        const sent = await encryptDirect(alice, b, text, [20]);
        const other = await encryptDirect(alice, binding({ conversationId: 8, clientMsgId: b.clientMsgId }), text, [20]);
        // History envelope of message b, content of another conversation: the envelope is
        // bound to the content hash, so no key opens.
        const res = await decryptMessage(alice, { content: other.content, binding: b, historyEnvelope: sent.historyEnvelope });
        expect(res).toMatchObject({ ok: false, reason: 'no_key' });
    });

    it('group round-trip via the group key message, bound to the message', async () => {
        const { alice, bob } = await aliceAndBob();
        const gen = await api.groupSenderGenerate();
        const recv = await api.groupReceiverFromDist(gen.distMsg);
        const b = binding();
        const sent = await encryptGroup(alice, b, text, { senderBytes: gen.senderBytes });
        expect(sent.newSenderBytes.length).toBeGreaterThan(0);

        const ok = await decryptMessage(bob, {
            content: sent.content, binding: b, historyEnvelope: null,
            groupKeyMessage: sent.groupKeyMessage, receiver: { receiverBytes: recv.receiverBytes },
        });
        expect(ok).toMatchObject({ ok: true, payload: text, source: 'group' });
        if (ok.ok) expect(ok.newReceiverBytes?.length).toBeGreaterThan(0);

        const moved = await decryptMessage(bob, {
            content: sent.content, binding: { ...b, editSeq: 1 }, historyEnvelope: null,
            groupKeyMessage: sent.groupKeyMessage, receiver: { receiverBytes: recv.receiverBytes },
        });
        expect(moved).toMatchObject({ ok: false, reason: 'no_key' });
    });

    // Review fix: every recipient knows mk. A member (or the DM peer) together with the
    // server must not be able to pair it with other content under the sender's name.
    async function forgedUnder(mk: Uint8Array, b: Binding, body: string) {
        const { ciphertext } = await api.v4EncryptContent(
            mk, (await import('./binding')).bindingBytes(b), new TextEncoder().encode(JSON.stringify({ v: 1, t: 'text', body })),
        );
        return `v4:${b64(ciphertext)}`;
    }

    it('a group member who knows mk cannot pair it with other content', async () => {
        const { alice, bob } = await aliceAndBob();
        const gen = await api.groupSenderGenerate();
        const recvBob = await api.groupReceiverFromDist(gen.distMsg);
        const recvCarol = await api.groupReceiverFromDist(gen.distMsg);
        const b = binding();
        const sent = await encryptGroup(alice, b, text, { senderBytes: gen.senderBytes });
        const atBob = await decryptMessage(bob, {
            content: sent.content, binding: b, historyEnvelope: null,
            groupKeyMessage: sent.groupKeyMessage, receiver: { receiverBytes: recvBob.receiverBytes },
        });
        if (!atBob.ok) throw new Error('setup');

        const forged = await forgedUnder(atBob.mk, b, 'forged by bob');
        const atCarol = await decryptMessage(bob, {
            content: forged, binding: b, historyEnvelope: null,
            groupKeyMessage: sent.groupKeyMessage, receiver: { receiverBytes: recvCarol.receiverBytes },
        });
        expect(atCarol).toMatchObject({ ok: false, reason: 'no_key' });
    });

    it('the DM peer cannot change how the sender\'s message reads on the sender\'s devices', async () => {
        const { alice, bob } = await aliceAndBob();
        const b = binding();
        const sent = await encryptDirect(alice, b, text, [20]);
        const atBob = await decryptMessage(bob, { content: sent.content, binding: b, historyEnvelope: null, envelope: sent.envelopes[0].ciphertext });
        if (!atBob.ok) throw new Error('setup');
        const forged = await forgedUnder(atBob.mk, b, 'forged by bob');
        expect(await decryptMessage(alice, { content: forged, binding: b, historyEnvelope: sent.historyEnvelope }))
            .toMatchObject({ ok: false, reason: 'no_key' });
    });

    it('reports devices whose envelope failed', async () => {
        const { alice } = await aliceAndBob();
        const deps: V4Deps = {
            ...alice,
            drEncrypt: async (device, pt, aad) => {
                if (device === 21) throw new Error('no bundle');
                return alice.drEncrypt(device, pt, aad);
            },
        };
        const sent = await encryptDirect(deps, binding(), text, [20, 21]);
        expect(sent.envelopes.map((e) => e.deviceId)).toEqual([20]);
        expect(sent.failedDevices).toEqual([21]);
    });

    it('a hostile payload inside valid ciphertext is bad_payload', async () => {
        // A hostile sender encrypts and wraps a malformed payload correctly (bypassing encodePayload).
        const { alice } = await aliceAndBob();
        const b = binding();
        const { mk } = await api.v4GenerateMessageKey();
        const hostile = new TextEncoder().encode('{"v":1,"t":"file","url":"javascript:alert(1)"}');
        const { ciphertext } = await api.v4EncryptContent(mk, (await import('./binding')).bindingBytes(b), hostile);
        const { hash } = await api.v4ContentHash(ciphertext);
        const { wrapMessageKey } = await import('./historyEnvelope');
        const he = await wrapMessageKey(alice.ring.keys.get(1)!, 1, alice.ring.userId, { ...b, contentHash: hash }, mk);
        const res = await decryptMessage(alice, { content: `v4:${b64(ciphertext)}`, binding: b, historyEnvelope: he });
        expect(res).toEqual({ ok: false, reason: 'bad_payload' });
    });

    it('rejects content without the v4 prefix or with bad base64', async () => {
        const { alice } = await aliceAndBob();
        const b = binding();
        const sent = await encryptDirect(alice, b, text, [20]);
        for (const content of [sent.content.slice(3), `v3:${sent.content.slice(3)}`, 'v4:not base64!']) {
            expect(await decryptMessage(alice, { content, binding: b, historyEnvelope: sent.historyEnvelope }))
                .toEqual({ ok: false, reason: 'bad_content' });
        }
    });

    it('wipes the message key it generated', async () => {
        const { alice } = await aliceAndBob();
        const generated: Uint8Array[] = [];
        const deps: V4Deps = {
            ...alice,
            wasm: {
                ...api,
                v4GenerateMessageKey: async () => {
                    const r = await api.v4GenerateMessageKey();
                    generated.push(r.mk);
                    return r;
                },
            },
        };
        await encryptDirect(deps, binding(), text, [20]);
        expect(generated[0].every((x) => x === 0)).toBe(true);
    });

    it('builds the documented AAD layouts', () => {
        const b = binding();
        const ch = new Uint8Array(32).fill(0xc1);
        expect(new TextDecoder().decode(dmEnvelopeAad(b, ch).slice(0, 11))).toBe('vesper-v4dm');
        expect(dmEnvelopeAad(b, ch)).toHaveLength(11 + 44 + 32);
        expect(Array.from(dmEnvelopeAad(b, ch).slice(55))).toEqual(Array.from(ch));
        expect(() => dmEnvelopeAad(b, new Uint8Array(31))).toThrow(RangeError);
        const g = groupDistributionAad(7, 10, 20);
        expect(new TextDecoder().decode(g.slice(0, 11))).toBe('vesper-v4gk');
        expect(g).toHaveLength(11 + 24);
    });
});
