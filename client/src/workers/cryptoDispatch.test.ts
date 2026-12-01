import { describe, expect, it } from 'vitest';
import { loadWasm } from '../test/wasm';
import { createDispatch } from './cryptoDispatch';

const dispatch = createDispatch(loadWasm());
const u8 = (r: Record<string, unknown>, k: string) => r[k] as Uint8Array;

function binding(editSeq = 0): Uint8Array {
    const b = new Uint8Array(44);
    const v = new DataView(b.buffer);
    v.setBigUint64(0, BigInt(7)); v.setBigUint64(8, BigInt(1)); v.setBigUint64(16, BigInt(3));
    b.fill(9, 24, 40); v.setUint32(40, editSeq);
    return b;
}

describe('crypto worker dispatch (v4 operations)', () => {
    it('encrypts and decrypts v4 content, bound to the message', () => {
        const mk = u8(dispatch('v4GenerateMessageKey', {}), 'mk');
        expect(mk).toHaveLength(32);
        expect(u8(dispatch('v4GenerateClientMsgId', {}), 'clientMsgId')).toHaveLength(16);
        const plaintext = new TextEncoder().encode('hi bob');
        const ct = u8(dispatch('v4EncryptContent', { mk, binding: binding(), plaintext }), 'ciphertext');
        const pt = u8(dispatch('v4DecryptContent', { mk, binding: binding(), data: ct }), 'plaintext');
        expect(new TextDecoder().decode(pt)).toBe('hi bob');
        expect(() => dispatch('v4DecryptContent', { mk, binding: binding(1), data: ct })).toThrow();
    });

    it('carries a message key through a bound group session', () => {
        const gen = dispatch('groupSenderGenerate', {});
        const recv = dispatch('groupReceiverFromDist', { distMsgBytes: u8(gen, 'distMsg') });
        const mk = u8(dispatch('v4GenerateMessageKey', {}), 'mk');
        const contentHash = u8(dispatch('v4ContentHash', { data: new Uint8Array([1, 2, 3]) }), 'hash');
        expect(contentHash).toHaveLength(32);
        const enc = dispatch('groupSenderEncryptBound', {
            senderBytes: u8(gen, 'senderBytes'), plaintext: mk, binding: binding(), contentHash,
        });
        const dec = dispatch('groupReceiverDecryptBound', {
            receiverBytes: u8(recv, 'receiverBytes'), data: u8(enc, 'ciphertext'), binding: binding(), contentHash,
        });
        expect(Array.from(u8(dec, 'plaintext'))).toEqual(Array.from(mk));
        expect(u8(dec, 'newReceiverBytes').length).toBeGreaterThan(0);
        expect(() => dispatch('groupReceiverDecryptBound', {
            receiverBytes: u8(recv, 'receiverBytes'), data: u8(enc, 'ciphertext'), binding: binding(1), contentHash,
        })).toThrow();
        const otherHash = u8(dispatch('v4ContentHash', { data: new Uint8Array([9]) }), 'hash');
        expect(() => dispatch('groupReceiverDecryptBound', {
            receiverBytes: u8(recv, 'receiverBytes'), data: u8(enc, 'ciphertext'), binding: binding(), contentHash: otherHash,
        })).toThrow();
    });

    it('seals and opens a Recovery blob for one user', () => {
        const accountKeys = u8(dispatch('accountKeysBuild', {
            identitySecret: new Uint8Array(64).fill(3), versions: new Uint32Array([1]), keys: new Uint8Array(32).fill(1),
        }), 'accountKeys');
        expect(dispatch('accountKeysValidate', { bytes: accountKeys })).toEqual({ valid: true });
        const { display } = dispatch('recoveryKeyGenerate', {}) as { display: string };
        expect(dispatch('recoveryKeyNormalize', { input: display.toLowerCase() })).toEqual({ display });
        const blob = u8(dispatch('recoverySeal', { recoveryKey: display, userId: 42, accountKeys }), 'blob');
        const opened = u8(dispatch('recoveryOpen', { recoveryKey: display, userId: 42, blob }), 'accountKeys');
        expect(Array.from(opened)).toEqual(Array.from(accountKeys));
        expect(() => dispatch('recoveryOpen', { recoveryKey: display, userId: 43, blob })).toThrow();
    });

    it('rejects payloads of the wrong type and unknown operations', () => {
        expect(() => dispatch('v4EncryptContent', { mk: 'x', binding: binding(), plaintext: new Uint8Array(1) })).toThrow(/mk/);
        expect(() => dispatch('recoverySeal', { recoveryKey: 5, userId: 1, accountKeys: new Uint8Array(1) })).toThrow(/recoveryKey/);
        expect(() => dispatch('nope', {})).toThrow(/Unknown crypto operation/);
    });
});
