import { describe, expect, it } from 'vitest';
import { decodeChannelContent, decodeChannelPayload, encodeChannelPayload, encodeChannelText, MAX_CHANNEL_TEXT } from './channelContent';

describe('public channel content', () => {
    it('round-trips text', () => {
        expect(encodeChannelText('hello')).toBe('p1:hello');
        expect(decodeChannelContent(encodeChannelText('привіт 👋'))).toBe('привіт 👋');
    });

    it('decodes only the p1 prefix', () => {
        expect(decodeChannelContent('v3:abc')).toBeNull();
        expect(decodeChannelContent('v4:abc')).toBeNull();
        expect(decodeChannelContent('hello')).toBeNull();
        expect(decodeChannelContent('p1:')).toBe('');
    });

    it('rejects over-length text', () => {
        expect(() => encodeChannelText('x'.repeat(MAX_CHANNEL_TEXT + 1))).toThrow(RangeError);
        expect(encodeChannelText('x'.repeat(MAX_CHANNEL_TEXT))).toHaveLength(MAX_CHANNEL_TEXT + 3);
    });

    it('p2 round-trips a file payload', () => {
        const file = {
            v: 1, t: 'file', path: '7/abc', name: 'a.pdf', mime: 'application/pdf', size: 3,
            key: btoa(String.fromCharCode(...new Uint8Array(44).fill(1))),
        } as const;
        const content = encodeChannelPayload(file);
        expect(content.startsWith('p2:')).toBe(true);
        expect(decodeChannelPayload(content)).toEqual({ ok: true, payload: file });
    });

    it('decodeChannelPayload returns null for p1', () => {
        expect(decodeChannelPayload('p1:hello')).toBeNull();
        expect(decodeChannelPayload('v4:AAAA')).toBeNull();
    });

    it('decodeChannelPayload rejects a bad p2 body', () => {
        expect(decodeChannelPayload('p2:{"v":1,"t":"gif","id":"no spaces"}')).toEqual({ ok: false, error: 'malformed' });
    });

    it('p1 text is not a p2 payload', () => {
        expect(decodeChannelContent(encodeChannelPayload({ v: 1, t: 'gif', id: 'abc' }))).toBeNull();
    });
});
