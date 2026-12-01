import { describe, expect, it } from 'vitest';
import { b64, unb64 } from './encoding';
import { importHistoryKey, unwrapMessageKey, wrapMessageKey } from './historyEnvelope';

const ref = { clientMsgId: 'ab'.repeat(16), editSeq: 0, contentHash: new Uint8Array(32).fill(0xc1) };
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function ringOf(...versions: number[]) {
    const ring = new Map<number, CryptoKey>();
    for (const v of versions) ring.set(v, await importHistoryKey(rand(32)));
    return ring;
}

describe('history-key envelope', () => {
    it('round-trips a message key', async () => {
        const ring = await ringOf(1, 2);
        const mk = rand(32);
        const env = await wrapMessageKey(ring.get(2)!, 2, 42, ref, mk);
        const bytes = unb64(env)!;
        expect(Array.from(bytes.slice(0, 4))).toEqual([0, 0, 0, 2]);
        expect(bytes).toHaveLength(4 + 12 + 32 + 16);
        expect(Array.from((await unwrapMessageKey(ring, 42, ref, env))!)).toEqual(Array.from(mk));
    });

    it('returns null for another binding, user, version or a tampered envelope', async () => {
        const ring = await ringOf(1, 2);
        const env = await wrapMessageKey(ring.get(1)!, 1, 42, ref, rand(32));
        expect(await unwrapMessageKey(ring, 43, ref, env)).toBeNull();
        expect(await unwrapMessageKey(ring, 42, { ...ref, clientMsgId: 'cd'.repeat(16) }, env)).toBeNull();
        expect(await unwrapMessageKey(ring, 42, { ...ref, editSeq: 1 }, env)).toBeNull();
        // Review fix: the envelope is bound to the exact content, not only to the message id.
        expect(await unwrapMessageKey(ring, 42, { ...ref, contentHash: new Uint8Array(32).fill(0xc2) }, env)).toBeNull();
        expect(await unwrapMessageKey(ring, 42, { ...ref, contentHash: new Uint8Array(31) }, env)).toBeNull();
        expect(await unwrapMessageKey(await ringOf(2), 42, ref, env)).toBeNull();

        const bytes = unb64(env)!;
        const relabelled = bytes.slice(); relabelled[3] = 2;     // claim version 2
        expect(await unwrapMessageKey(ring, 42, ref, b64(relabelled))).toBeNull();
        const flipped = bytes.slice(); flipped[20] ^= 1;
        expect(await unwrapMessageKey(ring, 42, ref, b64(flipped))).toBeNull();
        expect(await unwrapMessageKey(ring, 42, ref, b64(bytes.slice(0, 40)))).toBeNull();
        expect(await unwrapMessageKey(ring, 42, ref, 'not base64!')).toBeNull();
    });

    it('imports history keys as non-extractable and wipes the raw bytes', async () => {
        const raw = rand(32);
        const key = await importHistoryKey(raw);
        expect(key.extractable).toBe(false);
        await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
        expect(raw.every((b) => b === 0)).toBe(true);
    });

    it('refuses to wrap a key that is not 32 bytes', async () => {
        const ring = await ringOf(1);
        await expect(wrapMessageKey(ring.get(1)!, 1, 42, ref, rand(31))).rejects.toThrow();
    });
});
