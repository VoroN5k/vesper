import { describe, expect, it } from 'vitest';
import { inboxStoreOn, memoryKv, memoryInboxStore } from './inboxStore';

describe('inbox store', () => {
    it('round-trips cursor, request and send log', async () => {
        const s = memoryInboxStore();
        expect(await s.loadCursor(7)).toBeNull();
        await s.saveCursor(7, { afterId: 42, changesSince: '2026-11-29T10:00:00.000Z' });
        expect(await s.loadCursor(7)).toEqual({ afterId: 42, changesSince: '2026-11-29T10:00:00.000Z' });

        await s.saveRequest(100, { status: 'pending', conversationId: 7, editSeq: 0, at: 5 });
        expect(await s.loadRequest(100)).toEqual({ status: 'pending', conversationId: 7, editSeq: 0, at: 5 });
        expect(await s.listRequests()).toEqual([[100, { status: 'pending', conversationId: 7, editSeq: 0, at: 5 }]]);
        await s.deleteRequest(100);
        expect(await s.loadRequest(100)).toBeNull();

        const id = 'a'.repeat(32);
        await s.logSend(id, 1, { conversationId: 7, devices: [3, 4], at: 9 });
        expect(await s.loadSend(id, 1)).toEqual({ conversationId: 7, devices: [3, 4], at: 9 });
        expect(await s.loadSend(id, 0)).toBeNull();
    });

    it('malformed records read as null', async () => {
        const kv = memoryKv();
        const s = inboxStoreOn(kv, 1);
        await kv.put('c:1:7', { afterId: 'x', changesSince: 5 });
        await kv.put('r:1:100', { status: 'weird', conversationId: 7, editSeq: 0, at: 1 });
        await kv.put(`sl:1:${'b'.repeat(32)}:0`, { conversationId: 7, devices: ['3'], at: 1 });
        expect(await s.loadCursor(7)).toBeNull();
        expect(await s.loadRequest(100)).toBeNull();
        expect(await s.listRequests()).toEqual([]);
        expect(await s.loadSend('b'.repeat(32), 0)).toBeNull();
    });

    it('pruneSendLog removes entries older than the cutoff and returns the count', async () => {
        const s = memoryInboxStore();
        await s.logSend('a'.repeat(32), 0, { conversationId: 1, devices: [2], at: 100 });
        await s.logSend('b'.repeat(32), 0, { conversationId: 1, devices: [2], at: 300 });
        expect(await s.pruneSendLog(200)).toBe(1);
        expect(await s.loadSend('a'.repeat(32), 0)).toBeNull();
        expect(await s.loadSend('b'.repeat(32), 0)).not.toBeNull();
    });

    it('keys of one device are not visible to another', async () => {
        const kv = memoryKv();
        const a = inboxStoreOn(kv, 1);
        const b = inboxStoreOn(kv, 2);
        await a.saveCursor(7, { afterId: 1, changesSince: '2026-11-29T10:00:00.000Z' });
        await a.saveRequest(100, { status: 'answered', conversationId: 7, editSeq: 0, at: 1 });
        await a.logSend('a'.repeat(32), 0, { conversationId: 7, devices: [2], at: 1 });
        expect(await b.loadCursor(7)).toBeNull();
        expect(await b.listRequests()).toEqual([]);
        expect(await b.loadSend('a'.repeat(32), 0)).toBeNull();
        expect(await b.pruneSendLog(Number.MAX_SAFE_INTEGER)).toBe(0);
    });
});
