// Pure helpers for the landing's decorative motion. The "cipher" here is noise for the eye,
// not cryptography, so any random source will do; tests pass a fixed one.

export const CIPHER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Characters revealed per frame of the headline decode effect. */
const REVEAL_PER_FRAME = 1.4;

function noiseChar(rand: () => number): string {
    return CIPHER_ALPHABET[Math.floor(rand() * CIPHER_ALPHABET.length) % CIPHER_ALPHABET.length];
}

/** `length` characters of base64-looking noise. */
export function cipherNoise(length: number, rand: () => number): string {
    return Array.from({ length }, () => noiseChar(rand)).join('');
}

/** One frame of the decode effect: the start of `target` is real, the rest is noise, spaces stay. */
export function decodeFrame(target: string, frame: number, rand: () => number): string {
    return [...target]
        .map((ch, i) => (ch === ' ' || i < frame * REVEAL_PER_FRAME ? ch : noiseChar(rand)))
        .join('');
}

export function decodeDone(target: string, frame: number): boolean {
    return frame * REVEAL_PER_FRAME > [...target].length;
}

export function easeOutCubic(t: number): number {
    return 1 - (1 - t) ** 3;
}

/** A small deterministic random source (mulberry32), for noise that must be the same on every render. */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
