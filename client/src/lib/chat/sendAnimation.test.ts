import { describe, expect, it } from 'vitest';
import type { Message } from '@/src/types/conversation.types';
import { entryAnimation, messageKey } from './sendAnimation';

const ME = 1;
const base = (over: Partial<Message> = {}): Message =>
    ({ content: 'hi', senderId: ME, conversationId: 5, createdAt: '2026-12-02T10:00:00Z', isRead: false, ...over });

describe('messageKey', () => {
    it('the optimistic bubble and its server echo share a key', () => {
        const optimistic = base({ _queueId: 'tmp-abc123' });
        const echo = base({ id: 77, clientMsgId: 'abc123' });
        expect(messageKey(optimistic, 0)).toBe(messageKey(echo, 3));
    });

    it('falls back to the server id, then the index', () => {
        expect(messageKey(base({ id: 9 }), 0)).toBe('msg-9');
        expect(messageKey(base(), 4)).toBe('idx-4');
    });
});

describe('entryAnimation', () => {
    it('an own message sent from this device gets the star, once', () => {
        const played = new Set<string>();
        const m = base({ _queueId: 'tmp-q1' });
        expect(entryAnimation(m, ME, played)).toBe('star');
        played.add(messageKey(m, 0));
        expect(entryAnimation(m, ME, played)).toBe('fade');
    });

    it('the server echo does not play it again', () => {
        const played = new Set(['c-q1']);
        expect(entryAnimation(base({ id: 5, clientMsgId: 'q1' }), ME, played)).toBe('fade');
    });

    it('incoming messages fade in', () => {
        expect(entryAnimation(base({ senderId: 2, id: 3 }), ME, new Set())).toBe('fade');
    });

    it('own messages loaded from the server (no _queueId) fade in', () => {
        expect(entryAnimation(base({ id: 4, clientMsgId: 'old' }), ME, new Set())).toBe('fade');
    });
});
