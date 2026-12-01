import { describe, expect, it } from 'vitest';
import type { Message } from '@/src/types/conversation.types';
import { reconcileScheduledMessage } from '@/src/lib/reconcileScheduled';

const ME = 7;

function optimistic(content: string, cipher: string): Message {
    return {
        content, senderId: ME, conversationId: 1,
        createdAt: '2026-01-01T12:00:00.000Z', deletedAt: null, editedAt: null,
        reactions: [], replyToId: null, isRead: false,
        isPending: true, _queueId: 'tmp-1', _pendingCipher: cipher,
        scheduledAt: '2026-01-01T13:00:00.000Z', metadata: null,
    } as Message;
}

function fromServer(id: number, cipher: string, senderId: number = ME): Message {
    return {
        id, content: cipher, senderId, conversationId: 1,
        createdAt: '2026-01-01T12:00:01.000Z', deletedAt: null, editedAt: null,
        reactions: [], replyToId: null, isRead: false,
        scheduledAt: '2026-01-01T13:00:00.000Z', metadata: null,
    } as Message;
}

describe('reconcileScheduledMessage', () => {
    it('replaces the optimistic copy instead of adding a second message', () => {
        const prev = [optimistic('hello', 'v3:abc')];

        const { messages, plaintext } = reconcileScheduledMessage(prev, fromServer(42, 'v3:abc'), ME);

        expect(messages).toHaveLength(1);
        expect(messages[0].id).toBe(42);
        expect(messages[0].content).toBe('hello');
        expect(messages[0].isPending).toBe(false);
        expect(messages[0]._pendingCipher).toBeUndefined();
        expect(plaintext).toBe('hello');
    });

    it('ignores a message that is already in the list', () => {
        const existing = { ...fromServer(42, 'v3:abc'), content: 'hello' };

        const { messages, plaintext } = reconcileScheduledMessage([existing], fromServer(42, 'v3:abc'), ME);

        expect(messages).toEqual([existing]);
        expect(plaintext).toBeNull();
    });

    it('appends when no optimistic copy matches (sent from another device)', () => {
        const prev = [optimistic('other', 'v3:zzz')];

        const { messages, plaintext } = reconcileScheduledMessage(prev, fromServer(42, 'v3:abc'), ME);

        expect(messages).toHaveLength(2);
        expect(messages[1].id).toBe(42);
        expect(plaintext).toBeNull();
    });

    it("never matches another user's optimistic message", () => {
        const prev = [optimistic('hello', 'v3:abc')];

        const { messages } = reconcileScheduledMessage(prev, fromServer(42, 'v3:abc', 99), ME);

        expect(messages).toHaveLength(2);
    });
});
