import { describe, expect, it } from 'vitest';
import { b64, be32, be64, bytesToHex, concat, hexToBytes, unb64 } from './encoding';

describe('v4 encoding', () => {
    it('round-trips standard base64 with padding', () => {
        for (const n of [0, 1, 2, 3, 31, 32, 33, 300]) {
            const bytes = crypto.getRandomValues(new Uint8Array(n));
            const s = b64(bytes);
            expect(s).toMatch(/^[A-Za-z0-9+/]*={0,2}$/);
            expect(Array.from(unb64(s)!)).toEqual(Array.from(bytes));
        }
        expect(b64(new Uint8Array([0xfb, 0xff]))).toBe('+/8=');
    });

    it('rejects base64url, bad padding and garbage', () => {
        for (const bad of ['-_8=', '+/8', 'A===', 'ab$d', ' AAAA', 'AAAA\n']) {
            expect(unb64(bad)).toBeNull();
        }
    });

    it('converts lowercase hex only', () => {
        expect(bytesToHex(new Uint8Array([0, 0xab, 0xff]))).toBe('00abff');
        expect(Array.from(hexToBytes('00abff')!)).toEqual([0, 0xab, 0xff]);
        expect(hexToBytes('00ABFF')).toBeNull();
        expect(hexToBytes('abc')).toBeNull();
        expect(hexToBytes('zz')).toBeNull();
    });

    it('writes big-endian integers within range', () => {
        expect(Array.from(be32(0x01020304))).toEqual([1, 2, 3, 4]);
        expect(Array.from(be64(258))).toEqual([0, 0, 0, 0, 0, 0, 1, 2]);
        expect(Array.from(be64(Number.MAX_SAFE_INTEGER))).toEqual([0, 0x1f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
        expect(() => be64(-1)).toThrow(RangeError);
        expect(() => be64(2 ** 53)).toThrow(RangeError);
        expect(() => be64(1.5)).toThrow(RangeError);
        expect(() => be32(2 ** 32)).toThrow(RangeError);
    });

    it('concatenates byte arrays', () => {
        expect(Array.from(concat(new Uint8Array([1]), new Uint8Array([]), new Uint8Array([2, 3])))).toEqual([1, 2, 3]);
    });
});
