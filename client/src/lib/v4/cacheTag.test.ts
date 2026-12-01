import { describe, expect, it } from 'vitest';
import { messageTag, previewTag } from './cacheTag';

const m = { conversationId: 1, senderId: 2, senderDeviceId: 3, clientMsgId: 'a'.repeat(32), editSeq: 0, content: 'v4:AAAA' };

describe('cache tags', () => {
    it('are stable for the same message', async () => {
        expect(await messageTag(m)).toBe(await messageTag({ ...m }));
        expect(await messageTag(m)).toMatch(/^[0-9a-f]{64}$/);
    });

    it('change with every bound field', async () => {
        const base = await messageTag(m);
        for (const over of [{ conversationId: 9 }, { senderId: 9 }, { senderDeviceId: 9 }, { clientMsgId: 'b'.repeat(32) }, { editSeq: 1 }, { content: 'v4:BBBB' }]) {
            expect(await messageTag({ ...m, ...over })).not.toBe(base);
        }
    });

    it('preview tags bind chat, sender and content', async () => {
        const base = await previewTag(1, 2, 'v4:AAAA');
        expect(await previewTag(1, 2, 'v4:AAAA')).toBe(base);
        expect(await previewTag(9, 2, 'v4:AAAA')).not.toBe(base);
        expect(await previewTag(1, 9, 'v4:AAAA')).not.toBe(base);
        expect(await previewTag(1, 2, 'v4:BBBB')).not.toBe(base);
    });
});
