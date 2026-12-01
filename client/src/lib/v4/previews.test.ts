import { describe, expect, it } from 'vitest';
import { previewTag } from './cacheTag';
import { applyInboxEvent, newestVisible, previewFor } from './previews';
import type { Message } from '@/src/types/conversation.types';
import type { V4Payload } from './payload';

const CONV = 3;

async function cacheWith(entries: Array<[number, number, string, V4Payload]>) {
    const m = new Map<number, { tag: string; p: V4Payload }>();
    for (const [id, sender, content, p] of entries) m.set(id, { tag: await previewTag(CONV, sender, content), p });
    return async (id: number, tag: string) => (m.get(id)?.tag === tag ? m.get(id)!.p : null);
}

describe('previewFor', () => {
    it('channel posts preview their text without the cache', async () => {
        expect(await previewFor({ id: 1, content: 'p1:hello', senderId: 2 }, 'CHANNEL', CONV, async () => null)).toBe('hello');
    });

    it('v4 messages preview from the bound payload cache, never from the content string', async () => {
        const load = await cacheWith([[5, 2, 'v4:A', { v: 1, t: 'text', body: 'cached text' }], [6, 2, 'v4:B', { v: 1, t: 'gif', id: 'x' }]]);
        expect(await previewFor({ id: 5, content: 'v4:A', senderId: 2 }, 'DIRECT', CONV, load)).toBe('cached text');
        expect(await previewFor({ id: 6, content: 'v4:B', senderId: 2 }, 'GROUP', CONV, load)).toBe('🎞 GIF');
        expect(await previewFor({ id: 7, content: 'v4:C', senderId: 2 }, 'DIRECT', CONV, load)).toBeNull();
    });

    it('a cached entry is not shown for another chat, sender or content', async () => {
        const load = await cacheWith([[5, 2, 'v4:A', { v: 1, t: 'text', body: 'secret' }]]);
        expect(await previewFor({ id: 5, content: 'v4:A', senderId: 9 }, 'DIRECT', CONV, load)).toBeNull();
        expect(await previewFor({ id: 5, content: 'v4:Z', senderId: 2 }, 'DIRECT', CONV, load)).toBeNull();
        expect(await previewFor({ id: 5, content: 'v4:A', senderId: 2 }, 'DIRECT', CONV + 1, load)).toBeNull();
    });

    it('a failing cache is treated as a miss', async () => {
        expect(await previewFor({ id: 5, content: 'v4:X', senderId: 2 }, 'DIRECT', CONV, async () => { throw new Error('idb'); })).toBeNull();
    });

    it('a p2 channel post previews its payload', async () => {
        const content = 'p2:' + JSON.stringify({ v: 1, t: 'gif', id: 'abc' });
        expect(await previewFor({ id: 1, content, senderId: 2 }, 'CHANNEL', 3, async () => null)).toBe('🎞 GIF');
    });

    it('newestVisible skips deleted messages', () => {
        const m = (id: number, deletedAt: string | null) => ({ id, deletedAt } as unknown as Message);
        expect(newestVisible([m(1, null), m(2, null), m(3, '2026-11-29T00:00:00Z')])?.id).toBe(2);
        expect(newestVisible([m(1, 'x')])).toBeNull();
        expect(newestVisible([])).toBeNull();
    });
});

describe('applyInboxEvent (plan 5c sidebar)', () => {
    const conv = (id: number, lastId: number) => ({ id, type: 'DIRECT', lastMessage: { id: lastId, content: '', senderId: 2, createdAt: 'x', fileUrl: null } }) as unknown as import('@/src/types/conversation.types').Conversation;

    it('sidebar preview updates for a chat that is not open', () => {
        const out = applyInboxEvent([conv(1, 10), conv(2, 20)], {
            conversationId: 2, messageId: 20, editSeq: 0, state: 'ok', shown: { ok: true, payload: { v: 1, t: 'text', body: 'hello' } },
        });
        expect(out[1].lastMessage).toMatchObject({ content: 'hello' });
        expect(out[1].lastMessage?._decryptState).toBeUndefined();
        expect(out[0].lastMessage?.content).toBe('');
    });

    it('a waiting last message is marked; other messages change nothing', () => {
        const list = [conv(1, 10)];
        expect(applyInboxEvent(list, { conversationId: 1, messageId: 10, editSeq: 0, state: 'waiting', shown: { ok: false, reason: 'no_key' } })[0].lastMessage)
            .toMatchObject({ content: '', _decryptState: 'waiting' });
        expect(applyInboxEvent(list, { conversationId: 1, messageId: 9, editSeq: 0, state: 'ok', shown: { ok: true, payload: { v: 1, t: 'text', body: 'old' } } }))
            .toBe(list);
    });
});
