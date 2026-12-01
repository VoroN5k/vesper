import { describe, expect, it } from 'vitest';
import { decodePayload, encodePayload, GIF_URL, type V4Payload } from './payload';

const enc = new TextEncoder();
const raw = (v: unknown) => enc.encode(JSON.stringify(v));
const key44 = btoa(String.fromCharCode(...new Uint8Array(44).fill(7)));

const file = {
    v: 1, t: 'file', path: '1/9f3c2a1e-4b5d-4c6e-8f7a-0b1c2d3e4f50.jpg', name: 'photo.jpg',
    mime: 'image/jpeg', size: 1234, key: key44,
} as const;

describe('v4 payload', () => {
    it('round-trips every kind', () => {
        const samples: V4Payload[] = [
            { v: 1, t: 'text', body: 'hi 👋' },
            { v: 1, t: 'text', body: 'gone soon', ttl: 300 },
            { ...file },
            { ...file, meta: { width: 10, height: 20 } },
            { ...file, mime: 'audio/webm', meta: { duration: 12.5, waveform: [0, 128, 255] }, ttl: 86400 },
            { v: 1, t: 'sticker', id: 'ckx1a2b3c4d5e6f7g8h9i0j1' },
            { v: 1, t: 'text', body: 'fw', fwd: { name: 'alice' } },
            { v: 1, t: 'gif', id: 'xT9IgG50Fb7Mi0prBC' },
        ];
        for (const p of samples) {
            expect(decodePayload(encodePayload(p))).toEqual({ ok: true, payload: p });
        }
    });

    it('rejects unsupported versions and kinds', () => {
        expect(decodePayload(raw({ v: 2, t: 'text', body: 'x' }))).toEqual({ ok: false, error: 'unsupported' });
        expect(decodePayload(raw({ v: 1, t: 'poll', body: 'x' }))).toEqual({ ok: false, error: 'unsupported' });
    });

    it('rejects malformed input without throwing', () => {
        const bad = [
            new Uint8Array([0xff, 0xfe]),           // invalid UTF-8
            enc.encode('not json'),
            raw('str'), raw([]), raw(null), raw(5),
            raw({ v: 1, t: 'text' }),               // missing body
            raw({ v: 1, t: 'text', body: 5 }),
            raw({ v: 1, t: 'sticker', packId: 3, stickerId: 9 }),
            raw({ ...file, size: -1 }),
            raw({ ...file, size: 1.5 }),
            raw({ ...file, key: btoa('short') }),
            raw({ ...file, meta: 'x' }),
            raw({ ...file, meta: [1] }),
        ];
        for (const b of bad) {
            expect(decodePayload(b)).toEqual({ ok: false, error: 'malformed' });
        }
    });

    it('file uses a storage path, not a url', () => {
        const { path: _path, ...noPath } = file;
        void _path;
        expect(decodePayload(raw({ ...noPath, url: '/storage/chat-files/1/abc.bin' }))).toEqual({ ok: false, error: 'malformed' });
        for (const path of ['../x', '/storage/1/a', '1/a b', '1/../a', '1234567890123/a', 'a/b', '1/a.b.c', '1/a.' + 'x'.repeat(11), 'javascript:alert(1)']) {
            expect(decodePayload(raw({ ...file, path }))).toEqual({ ok: false, error: 'malformed' });
        }
        expect(decodePayload(raw({ ...file, path: '12/9f3c-ab.webm' })).ok).toBe(true);
        expect(decodePayload(raw({ ...file, path: '12/noext' })).ok).toBe(true);
    });

    it('gif round-trip and id rule', () => {
        for (const id of ['a-b', 'x'.repeat(33), '', '../x', 'a b']) {
            expect(decodePayload(raw({ v: 1, t: 'gif', id }))).toEqual({ ok: false, error: 'malformed' });
        }
        expect(GIF_URL('abc123')).toBe('https://media.giphy.com/media/abc123/giphy.gif');
    });

    it('ttl only from the fixed set', () => {
        for (const ttl of [31, 0, -1, '300', 1e9]) {
            expect(decodePayload(raw({ v: 1, t: 'text', body: 'x', ttl }))).toEqual({ ok: false, error: 'malformed' });
        }
        for (const ttl of [30, 300, 3600, 86400, 604800]) {
            expect(decodePayload(raw({ v: 1, t: 'gif', id: 'a', ttl })).ok).toBe(true);
        }
    });

    it('rejects file names with control or bidi-override characters', () => {
        for (const name of ['a\nb.txt', 'a\u0000.txt', 'invoice‮txt.exe', 'x⁦y', 'a\u007f', 'a‏b']) {
            expect(decodePayload(raw({ ...file, name }))).toEqual({ ok: false, error: 'malformed' });
        }
    });

    it('rejects active or odd mime types', () => {
        for (const mime of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/javascript', 'application/javascript',
            'Image/JPEG', 'image', 'image/jpeg; charset=x', '']) {
            expect(decodePayload(raw({ ...file, mime })).ok).toBe(false);
        }
    });

    it('meta keeps only known keys and checks their types', () => {
        const res = decodePayload(raw({ ...file, meta: { width: 10, evil: '<script>', __proto__: { x: 1 } } }));
        expect(res).toEqual({ ok: true, payload: { ...file, meta: { width: 10 } } });
        for (const meta of [{ width: '10' }, { duration: 3601 }, { waveform: [256] }, { waveform: new Array(129).fill(1) }, { height: -1 }]) {
            expect(decodePayload(raw({ ...file, meta })).ok).toBe(false);
        }
    });

    it('rejects oversized fields', () => {
        expect(decodePayload(raw({ v: 1, t: 'text', body: 'x'.repeat(4097) }))).toEqual({ ok: false, error: 'too_large' });
        expect(decodePayload(raw({ ...file, name: 'n'.repeat(256) }))).toEqual({ ok: false, error: 'too_large' });
        expect(decodePayload(raw({ ...file, size: 10 * 1024 * 1024 + 1 }))).toEqual({ ok: false, error: 'too_large' });
        expect(decodePayload(new Uint8Array(70_000))).toEqual({ ok: false, error: 'too_large' });
    });

    it('keeps only known fields and never pollutes prototypes', () => {
        const res = decodePayload(enc.encode('{"v":1,"t":"text","body":"x","extra":1,"__proto__":{"polluted":true}}'));
        expect(res).toEqual({ ok: true, payload: { v: 1, t: 'text', body: 'x' } });
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('refuses to encode an invalid payload', () => {
        expect(() => encodePayload({ v: 1, t: 'text', body: 'x'.repeat(4097) })).toThrow();
    });

    it('accepts sticker {id: cuid}', () => {
        const p = { v: 1, t: 'sticker', id: 'clq9z8y7x6w5v4u3t2s1r0p9' } as const;
        expect(decodePayload(raw(p))).toEqual({ ok: true, payload: p });
    });

    it('rejects numeric sticker ids', () => {
        expect(decodePayload(raw({ v: 1, t: 'sticker', id: 12345678901234567890 })).ok).toBe(false);
        expect(decodePayload(raw({ v: 1, t: 'sticker', id: 'SHORT' })).ok).toBe(false);
        expect(decodePayload(raw({ v: 1, t: 'sticker', id: 'A'.repeat(24) })).ok).toBe(false);
    });

    it('accepts fwd.name', () => {
        const p = { ...file, fwd: { name: 'Бобік 🐶' } };
        expect(decodePayload(raw(p))).toEqual({ ok: true, payload: p });
    });

    it('drops unknown fwd fields', () => {
        const r = decodePayload(raw({ v: 1, t: 'gif', id: 'abc', fwd: { name: 'a', userId: 5 } }));
        expect(r).toEqual({ ok: true, payload: { v: 1, t: 'gif', id: 'abc', fwd: { name: 'a' } } });
    });

    it('rejects fwd.name with a bidi override', () => {
        expect(decodePayload(raw({ v: 1, t: 'text', body: 'x', fwd: { name: 'a‮b' } }))).toEqual({ ok: false, error: 'malformed' });
    });

    it('rejects fwd.name of 65 chars', () => {
        expect(decodePayload(raw({ v: 1, t: 'text', body: 'x', fwd: { name: 'a'.repeat(65) } })).ok).toBe(false);
        expect(decodePayload(raw({ v: 1, t: 'text', body: 'x', fwd: { name: '' } })).ok).toBe(false);
        expect(decodePayload(raw({ v: 1, t: 'text', body: 'x', fwd: 'alice' })).ok).toBe(false);
    });

    // Call records (Telegram-like "Outgoing call · 1:13"): sent by the caller's client after the call.
    describe('call record', () => {
        it('round-trips, with a duration only for an answered call', () => {
            const samples: V4Payload[] = [
                { v: 1, t: 'call', kind: 'audio', outcome: 'answered', dur: 73 },
                { v: 1, t: 'call', kind: 'video', outcome: 'missed' },
                { v: 1, t: 'call', kind: 'audio', outcome: 'declined' },
                { v: 1, t: 'call', kind: 'audio', outcome: 'busy' },
            ];
            for (const p of samples) expect(decodePayload(encodePayload(p))).toEqual({ ok: true, payload: p });
        });

        it('rejects unknown kinds, outcomes and bad durations', () => {
            const base = { v: 1, t: 'call', kind: 'audio', outcome: 'answered', dur: 5 };
            for (const bad of [
                { ...base, kind: 'screen' },
                { ...base, outcome: 'hacked' },
                { ...base, dur: -1 },
                { ...base, dur: 1.5 },
                { ...base, dur: 86_401 },
                { ...base, dur: '5' },
                { ...base, outcome: 'missed' },            // only an answered call has a duration
            ]) expect(decodePayload(raw(bad)).ok).toBe(false);
        });

        it('drops unknown keys, ttl and a forwarded label', () => {
            const r = decodePayload(raw({ v: 1, t: 'call', kind: 'audio', outcome: 'missed', ttl: 30, fwd: { name: 'a' }, x: 1 }));
            expect(r).toEqual({ ok: true, payload: { v: 1, t: 'call', kind: 'audio', outcome: 'missed' } });
        });
    });
});
