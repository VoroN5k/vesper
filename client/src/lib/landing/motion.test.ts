import { describe, expect, it } from 'vitest';
import { CIPHER_ALPHABET, cipherNoise, decodeDone, decodeFrame, easeOutCubic, seededRandom } from './motion';

const zero = () => 0;

describe('cipherNoise', () => {
    it('has the requested length and only cipher characters', () => {
        const noise = cipherNoise(44, Math.random);
        expect(noise).toHaveLength(44);
        expect([...noise].every(ch => CIPHER_ALPHABET.includes(ch))).toBe(true);
    });

    it('follows the random source', () => {
        expect(cipherNoise(5, zero)).toBe('AAAAA');
    });
});

describe('decodeFrame', () => {
    const target = 'о 8 біля';

    it('frame 0 keeps the spaces and shows none of the text', () => {
        const f = decodeFrame(target, 0, zero);
        expect(f).toBe('A A AAAA');
    });

    it('frame 2 reveals the first three characters', () => {
        expect(decodeFrame(target, 2, zero)).toBe('о 8 AAAA');
    });

    it('ends on the target', () => {
        expect(decodeFrame(target, 100, zero)).toBe(target);
    });
});

describe('decodeDone', () => {
    it('is done once the reveal passes the end', () => {
        expect(decodeDone('abcd', 2)).toBe(false);
        expect(decodeDone('abcd', 3)).toBe(true);
    });
});

describe('easeOutCubic', () => {
    it('starts at 0, ends at 1, is fast first', () => {
        expect(easeOutCubic(0)).toBe(0);
        expect(easeOutCubic(1)).toBe(1);
        expect(easeOutCubic(0.5)).toBe(0.875);
    });
});

describe('seededRandom', () => {
    it('repeats for the same seed and stays in [0, 1)', () => {
        const a = seededRandom(7), b = seededRandom(7);
        const xs = Array.from({ length: 50 }, () => a());
        expect(Array.from({ length: 50 }, () => b())).toEqual(xs);
        expect(xs.every(x => x >= 0 && x < 1)).toBe(true);
        expect(new Set(xs).size).toBeGreaterThan(40);
    });
});
