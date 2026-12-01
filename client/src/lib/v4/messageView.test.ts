import { describe, expect, it } from 'vitest';
import type { Message } from '@/src/types/conversation.types';
import { messagePreview, payloadText, previewText, toDisplayMessage, toPreviewText } from './messageView';

const base: Message = {
    id: 1, content: 'p1:hello', senderId: 2, conversationId: 3,
    createdAt: '2026-11-28T00:00:00Z', deletedAt: null, editedAt: null,
    reactions: [], replyToId: null, isRead: false,
} as Message;
const key44 = btoa(String.fromCharCode(...new Uint8Array(44)));

describe('message view', () => {
    it('shows channel text and its reply preview', () => {
        const msg = { ...base, replyTo: { id: 9, content: 'p1:earlier', sender: { id: 2, nickname: 'bob' } } } as Message;
        const shown = toDisplayMessage(msg, 'CHANNEL');
        expect(shown.content).toBe('hello');
        expect(shown.replyTo?.content).toBe('earlier');
        expect(shown._undecryptable).toBeUndefined();
    });

    it('shows a decrypted v4 text payload', () => {
        const shown = toDisplayMessage({ ...base, content: 'v4:AAAA' }, 'DIRECT', { ok: true, payload: { v: 1, t: 'text', body: 'hi' } });
        expect(shown.content).toBe('hi');
        expect(shown._undecryptable).toBeUndefined();
    });

    it('never shows ciphertext when decryption failed or is unknown', () => {
        for (const type of ['DIRECT', 'GROUP'] as const) {
            for (const reason of ['no_key', 'not_v4', 'bad_content', 'bad_payload'] as const) {
                const shown = toDisplayMessage({ ...base, content: 'v4:AAAA', replyTo: { id: 9, content: 'v4:BBBB', sender: { id: 2, nickname: 'b' } } } as Message,
                    type, { ok: false, reason });
                expect(shown.content).toBe('');
                expect(shown._undecryptable).toBe(true);
                expect(shown.replyTo?.content).toBe('');
            }
            expect(toDisplayMessage({ ...base, content: 'v4:AAAA' }, type).content).toBe('');
        }
    });

    it('keeps the decrypted payload for every kind', () => {
        const payload = { v: 1, t: 'file', path: '1/a.jpg', name: 'a.jpg', mime: 'image/jpeg', size: 1, key: key44 } as const;
        const file = toDisplayMessage({ ...base, fileUrl: '/storage/b/1/a.jpg' }, 'DIRECT', { ok: true, payload });
        expect(file.content).toBe('');
        expect(file._payload).toEqual(payload);
        expect(file._undecryptable).toBeUndefined();
        const text = toDisplayMessage(base, 'GROUP', { ok: true, payload: { v: 1, t: 'text', body: 'hi', ttl: 30 } });
        expect(text._payload).toEqual({ v: 1, t: 'text', body: 'hi', ttl: 30 });
    });

    it('toDisplayMessage marks a mismatched file as undecryptable', () => {
        const payload = { v: 1, t: 'file', path: '1/a.jpg', name: 'a.jpg', mime: 'image/jpeg', size: 1, key: key44 } as const;
        for (const fileUrl of ['/storage/b/1/other.jpg', null]) {
            const shown = toDisplayMessage({ ...base, fileUrl }, 'DIRECT', { ok: true, payload });
            expect(shown._undecryptable).toBe(true);
            expect(shown._payload).toBeUndefined();
        }
        const gifWithFile = toDisplayMessage({ ...base, fileUrl: '/storage/b/1/x' }, 'GROUP', { ok: true, payload: { v: 1, t: 'gif', id: 'x' } });
        expect(gifWithFile._undecryptable).toBe(true);
    });

    it('channel p2 file shows its payload', () => {
        const payload = { v: 1, t: 'file', path: '1/a', name: 'a.pdf', mime: 'application/pdf', size: 1, key: key44 };
        const shown = toDisplayMessage({ ...base, content: 'p2:' + JSON.stringify(payload), fileUrl: '/storage/b/1/a' }, 'CHANNEL');
        expect(shown._payload).toEqual(payload);
        expect(shown.content).toBe('');
        const text = toDisplayMessage(base, 'CHANNEL');
        expect(text._payload).toEqual({ v: 1, t: 'text', body: 'hello' });
        const bad = toDisplayMessage({ ...base, content: 'p2:{"v":1,"t":"gif"}' }, 'CHANNEL');
        expect(bad._undecryptable).toBe(true);
    });

    it('payloadText and previewText', () => {
        expect(payloadText({ v: 1, t: 'text', body: 'hello' })).toBe('hello');
        expect(payloadText({ v: 1, t: 'gif', id: 'x' })).toBeNull();
        expect(previewText({ ok: true, payload: { v: 1, t: 'text', body: 'x'.repeat(200) } })).toHaveLength(120);
        expect(previewText({ ok: true, payload: { v: 1, t: 'file', path: '1/a.pdf', name: 'a.pdf', mime: 'application/pdf', size: 1, key: key44 } })).toBe('📎 a.pdf');
        expect(previewText({ ok: true, payload: { v: 1, t: 'sticker', id: 'ckx1a2b3c4d5e6f7g8h9i0j1' } })).toBe('🩷 Sticker');
        expect(previewText({ ok: true, payload: { v: 1, t: 'gif', id: 'x' } })).toBe('🎞 GIF');
        expect(previewText({ ok: true, payload: { v: 1, t: 'call', kind: 'audio', outcome: 'answered', dur: 5 } })).toBe('📞 Call');
        expect(previewText({ ok: true, payload: { v: 1, t: 'call', kind: 'video', outcome: 'missed' } })).toBe('📞 Missed video call');
        expect(previewText({ ok: false, reason: 'no_key' })).toBeNull();
        expect(previewText({ ok: true, payload: { v: 1, t: 'file', path: '1/v', name: 'voice.webm', mime: 'audio/webm', size: 1, key: key44, meta: { duration: 3 } } })).toBe('🎤 Voice message');
    });

    it('channel previews stay plain text; others need decryption', () => {
        expect(toPreviewText('p1:hi', 'CHANNEL')).toBe('hi');
        expect(toPreviewText('v4:AAAA', 'DIRECT')).toBeNull();
    });

    it('messagePreview uses the payload for attachments, never an empty string', () => {
        const file = { v: 1, t: 'file', path: '1/a', name: 'a.pdf', mime: 'application/pdf', size: 1, key: key44 } as const;
        expect(messagePreview({ ...base, content: '', _payload: file })).toBe('📎 a.pdf');
        expect(messagePreview({ ...base, content: 'hi', _payload: { v: 1, t: 'text', body: 'hi' } })).toBe('hi');
        expect(messagePreview({ ...base, content: '', _payload: undefined })).toBe('');
    });
});

describe('message view decrypt states (plan 5c)', () => {
    it('toDisplayMessage maps waiting and failed', () => {
        const msg = { ...base, content: 'v4:AAAA' } as Message;
        expect(toDisplayMessage(msg, 'DIRECT', { ok: false, reason: 'no_key' }, 'waiting')).toMatchObject({ _undecryptable: true, _decryptState: 'waiting', content: '' });
        expect(toDisplayMessage(msg, 'DIRECT', { ok: false, reason: 'no_key' })).toMatchObject({ _undecryptable: true, _decryptState: 'failed' });
        expect(toDisplayMessage(msg, 'DIRECT', { ok: true, payload: { v: 1, t: 'text', body: 'hi' } }, 'ok')._decryptState).toBeUndefined();
    });
});
