// Byte helpers for v4 wire fields. v4 uses STANDARD base64 with padding everywhere
// (the server validates /^[A-Za-z0-9+/]+={0,2}$/), unlike the base64url of v3.

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
const HEX = /^(?:[0-9a-f]{2})*$/;

export function b64(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
}

/** Strict decoder: canonical standard base64 only, else null. */
export function unb64(s: string): Uint8Array | null {
    if (typeof s !== 'string' || s.length % 4 !== 0 || !B64.test(s)) return null;
    let bin: string;
    try {
        bin = atob(s);
    } catch {
        return null;
    }
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return b64(out) === s ? out : null;
}

export function bytesToHex(b: Uint8Array): string {
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Lowercase hex only, else null. */
export function hexToBytes(hex: string): Uint8Array | null {
    if (typeof hex !== 'string' || !HEX.test(hex)) return null;
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
    return out;
}

export function be32(n: number): Uint8Array {
    if (!Number.isInteger(n) || n < 0 || n > 0xffff_ffff) throw new RangeError(`u32 out of range: ${n}`);
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, n);
    return out;
}

export function be64(n: number): Uint8Array {
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`u64 out of safe range: ${n}`);
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigUint64(0, BigInt(n));
    return out;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let off = 0;
    for (const p of parts) {
        out.set(p, off);
        off += p.length;
    }
    return out;
}

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
