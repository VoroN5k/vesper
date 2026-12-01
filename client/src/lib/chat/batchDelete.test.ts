import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { deleteMessages } from './batchDelete';

afterEach(() => { vi.useRealTimers(); });

function fakeSocket(connected = true) {
    const handlers = new Map<string, Set<(d: unknown) => void>>();
    const emitted: unknown[] = [];
    const socket = {
        connected,
        on: (e: string, h: (d: unknown) => void) => { (handlers.get(e) ?? handlers.set(e, new Set()).get(e)!).add(h); },
        off: (e: string, h: (d: unknown) => void) => { handlers.get(e)?.delete(h); },
        emit: (e: string, d: unknown) => { emitted.push([e, d]); },
    } as unknown as Socket;
    const fire = (e: string, d: unknown) => handlers.get(e)?.forEach(h => h(d));
    const listeners = () => [...handlers.values()].reduce((n, s) => n + s.size, 0);
    return { socket, fire, emitted, listeners };
}

describe('deleteMessages', () => {
    it('resolves ok on messageDeleted and failed on deleteFailed, one by one', async () => {
        const s = fakeSocket();
        const done = deleteMessages(s.socket, [1, 2]);
        await Promise.resolve();
        expect(s.emitted).toEqual([['deleteMessage', { messageId: 1 }]]);
        s.fire('messageDeleted', { messageId: 1, conversationId: 5 });
        await Promise.resolve(); await Promise.resolve();
        expect(s.emitted).toHaveLength(2);
        s.fire('deleteFailed', { messageId: 2, error: 'forbidden' });
        await expect(done).resolves.toEqual({ ok: [1], failed: [2] });
        expect(s.listeners()).toBe(0);
    });

    it('rate limiting fails that message and all the rest', async () => {
        const s = fakeSocket();
        const done = deleteMessages(s.socket, [1, 2, 3]);
        await Promise.resolve();
        s.fire('rateLimited', { event: 'deleteMessage', retryAfter: 30 });
        await expect(done).resolves.toEqual({ ok: [], failed: [1, 2, 3] });
        expect(s.emitted).toHaveLength(1);
    });

    it('a rate limit of another event is ignored', async () => {
        const s = fakeSocket();
        const done = deleteMessages(s.socket, [1]);
        await Promise.resolve();
        s.fire('rateLimited', { event: 'typing', retryAfter: 3 });
        s.fire('messageDeleted', { messageId: 1, conversationId: 5 });
        await expect(done).resolves.toEqual({ ok: [1], failed: [] });
    });

    it('a silent server fails that message and the rest after one timeout (no 30 x 5 s wait)', async () => {
        vi.useFakeTimers();
        const s = fakeSocket();
        const done = deleteMessages(s.socket, [1, 2, 3], 5000);
        await vi.advanceTimersByTimeAsync(5000);
        await expect(done).resolves.toEqual({ ok: [], failed: [1, 2, 3] });
        expect(s.emitted).toHaveLength(1);
        expect(s.listeners()).toBe(0);
    });

    it('offline: everything fails at once and nothing is queued for later', async () => {
        const s = fakeSocket(false);
        await expect(deleteMessages(s.socket, [1, 2])).resolves.toEqual({ ok: [], failed: [1, 2] });
        expect(s.emitted).toEqual([]);
    });
});
