import { describe, expect, it } from 'vitest';
import { loadWasm } from '../../test/wasm';
import { bindingBytes, newClientMsgId, type Binding } from './binding';

const fixture: Binding = {
    conversationId: 7, senderUserId: 1, senderDeviceId: 3,
    clientMsgId: '09'.repeat(16), editSeq: 0,
};

describe('v4 binding', () => {
    it('has the fixed 44-byte layout', () => {
        const b = bindingBytes(fixture);
        expect(b).toHaveLength(44);
        expect(Array.from(b.slice(0, 8))).toEqual([0, 0, 0, 0, 0, 0, 0, 7]);
        expect(Array.from(b.slice(16, 24))).toEqual([0, 0, 0, 0, 0, 0, 0, 3]);
        expect(Array.from(b.slice(24, 40))).toEqual(new Array(16).fill(9));
        expect(Array.from(b.slice(40))).toEqual([0, 0, 0, 0]);
    });

    it('matches the Rust MessageBinding layout', () => {
        const w = loadWasm();
        const mk = w.v4GenerateMessageKey();
        const ct = w.v4EncryptContent(mk, bindingBytes(fixture), new Uint8Array([1, 2, 3]));
        expect(Array.from(w.v4DecryptContent(mk, bindingBytes(fixture), ct))).toEqual([1, 2, 3]);
        expect(() => w.v4DecryptContent(mk, bindingBytes({ ...fixture, editSeq: 1 }), ct)).toThrow();
    });

    it('rejects ids outside the safe integer range and malformed client ids', () => {
        expect(() => bindingBytes({ ...fixture, conversationId: -1 })).toThrow(RangeError);
        expect(() => bindingBytes({ ...fixture, senderUserId: 2 ** 53 })).toThrow(RangeError);
        expect(() => bindingBytes({ ...fixture, editSeq: 2 ** 32 })).toThrow(RangeError);
        expect(() => bindingBytes({ ...fixture, clientMsgId: 'AB'.repeat(16) })).toThrow(RangeError);
        expect(() => bindingBytes({ ...fixture, clientMsgId: 'ab' })).toThrow(RangeError);
    });

    it('creates random 32-hex client message ids', () => {
        const a = newClientMsgId();
        expect(a).toMatch(/^[0-9a-f]{32}$/);
        expect(newClientMsgId()).not.toBe(a);
    });
});
