import { describe, expect, it } from 'vitest';
import type { Conversation, LastMessage } from '@/src/types/conversation.types';
import { convPreview, formatListTime } from './convPreview';

const msg = (m: Partial<LastMessage>): LastMessage =>
    ({ id: 1, content: '', senderId: 2, createdAt: '2026-12-01T10:00:00Z', fileUrl: null, ...m });
const conv = (lastMessage: LastMessage | null, type: Conversation['type'] = 'DIRECT') =>
    ({ type, lastMessage }) as Conversation;

describe('convPreview', () => {
    it('text', () => expect(convPreview(conv(msg({ content: 'hi' })))).toEqual({ kind: 'text', text: 'hi' }));
    it('sticker and gif markers', () => {
        expect(convPreview(conv(msg({ content: '[sticker]abc' }))).kind).toBe('sticker');
        expect(convPreview(conv(msg({ content: '[gif]abc' }))).kind).toBe('gif');
    });
    it('waiting for key', () => expect(convPreview(conv(msg({ _decryptState: 'waiting' }))).kind).toBe('waiting'));
    it('encrypted (not yet decrypted) in E2E chats, file in channels', () => {
        expect(convPreview(conv(msg({}))).kind).toBe('encrypted');
        expect(convPreview(conv(msg({ fileUrl: 'x' }), 'CHANNEL')).kind).toBe('file');
        expect(convPreview(conv(msg({}), 'CHANNEL')).kind).toBe('none');
    });
    it('no message', () => expect(convPreview(conv(null)).kind).toBe('none'));
});

describe('formatListTime', () => {
    const now = new Date('2026-12-03T12:00:00');
    it('today → time', () => expect(formatListTime('2026-12-03T09:05:00', now, 'uk')).toMatch(/09:05/));
    it('within the last week → short weekday', () => {
        const s = formatListTime('2026-11-30T09:05:00', now, 'en');
        expect(s).toMatch(/^Mon/);
    });
    it('older → day.month', () => expect(formatListTime('2026-10-01T09:05:00', now, 'uk')).toMatch(/01\.10/));
    it('garbage → empty', () => expect(formatListTime('nope', now, 'uk')).toBe(''));
});
