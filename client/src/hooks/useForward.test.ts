// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import type { Socket } from 'socket.io-client';
import { describe, expect, it, vi } from 'vitest';
import type { Messenger } from '@/src/lib/v4/messenger';
import type { Conversation, Message } from '@/src/types/conversation.types';
import { useForward } from './useForward';

const key = btoa(String.fromCharCode(...new Uint8Array(44)));
const file = { v: 1, t: 'file', path: '5/blob-a', name: 'a.pdf', mime: 'application/pdf', size: 3, key } as const;

type Reply = 'echo' | 'failed' | 'silent';

function setup(reply: Reply = 'echo') {
    const handlers = new Map<string, Set<(d: unknown) => void>>();
    const socket = {
        connected: true,
        on: vi.fn((e: string, h: (d: unknown) => void) => { if (!handlers.has(e)) handlers.set(e, new Set()); handlers.get(e)!.add(h); }),
        off: vi.fn((e: string, h: (d: unknown) => void) => { handlers.get(e)?.delete(h); }),
        emit: vi.fn((e: string, p: { clientMsgId?: string }) => {
            if (e !== 'sendMessage' || reply === 'silent') return;
            const event = reply === 'echo' ? 'onMessage' : 'messageFailed';
            queueMicrotask(() => handlers.get(event)?.forEach((h) => h({ clientMsgId: p.clientMsgId, error: 'forbidden' })));
        }),
    } as unknown as Socket & { emit: ReturnType<typeof vi.fn> };
    const prepareSend = vi.fn(async (conv: { id: number }, _payload?: unknown) => ({  // eslint-disable-line @typescript-eslint/no-unused-vars
        conversationId: conv.id, clientMsgId: 'c'.repeat(32), content: 'v4:fw', envelopes: [], historyEnvelope: 'h', senderDeviceId: 1,
    }));
    const messenger = { prepareSend } as unknown as Messenger;
    const { result } = renderHook(() => useForward(messenger, socket));
    return { forward: result.current.forward, socket, prepareSend };
}

const msg = (over: Partial<Message> = {}): Message => ({
    id: 9, conversationId: 1, senderId: 2, content: '', createdAt: '2026-11-29T00:00:00Z', deletedAt: null, editedAt: null,
    reactions: [], replyToId: null, isRead: true, sender: { id: 2, nickname: 'alice', avatarUrl: null }, ...over,
} as Message);
const conv = (id: number, type: Conversation['type']) => ({ id, type, members: [] }) as unknown as Conversation;
const emitted = (socket: { emit: ReturnType<typeof vi.fn> }) =>
    socket.emit.mock.calls.filter(([e]) => e === 'sendMessage').map(([, p]) => p as Record<string, unknown>);

describe('useForward', () => {
    it('forwards a file without re-upload, keeping fileUrl', async () => {
        const { forward, socket, prepareSend } = setup();
        const ok = await forward(msg({ fileUrl: '/storage/b/5/blob-a', _payload: file }), conv(3, 'GROUP'));
        expect(ok).toBe(true);
        expect(prepareSend).toHaveBeenCalledWith({ id: 3, type: 'GROUP' }, { ...file, fwd: { name: 'alice' } });
        expect(emitted(socket)[0].fileUrl).toBe('/storage/b/5/blob-a');
        expect(emitted(socket)[0].conversationId).toBe(3);
    });

    it('refuses to forward a ttl message', async () => {
        const { forward, socket } = setup();
        expect(await forward(msg({ _payload: { v: 1, t: 'text', body: 'x', ttl: 30 } }), conv(3, 'DIRECT'))).toBe(false);
        expect(await forward(msg({ _payload: undefined }), conv(3, 'DIRECT'))).toBe(false);
        expect(emitted(socket)).toHaveLength(0);
    });

    it('forwards into a channel as p2', async () => {
        const { forward, socket, prepareSend } = setup();
        await forward(msg({ fileUrl: '/storage/b/5/blob-a', _payload: file }), conv(4, 'CHANNEL'));
        expect(prepareSend).not.toHaveBeenCalled();
        const p = emitted(socket)[0];
        expect(String(p.content).startsWith('p2:')).toBe(true);
        expect(JSON.parse(String(p.content).slice(3)).fwd).toEqual({ name: 'alice' });
        await forward(msg({ _payload: { v: 1, t: 'text', body: 'hi' } }), conv(4, 'CHANNEL'));
        expect(emitted(socket)[1].content).toBe('p2:{"v":1,"t":"text","body":"hi","fwd":{"name":"alice"}}');
    });

    it('adds fwd.name from the original sender', async () => {
        const { forward, prepareSend } = setup();
        await forward(msg({ _payload: { v: 1, t: 'text', body: 'hi' } }), conv(3, 'DIRECT'));
        expect(prepareSend.mock.calls[0][1]).toEqual({ v: 1, t: 'text', body: 'hi', fwd: { name: 'alice' } });
    });

    it('reports failure when the server rejects the forwarded message', async () => {
        const { forward } = setup('failed');
        expect(await forward(msg({ _payload: { v: 1, t: 'text', body: 'hi' } }), conv(3, 'DIRECT'))).toBe(false);
    });

    it('reports failure when the server never answers', async () => {
        vi.useFakeTimers();
        try {
            const { forward } = setup('silent');
            const pending = forward(msg({ _payload: { v: 1, t: 'text', body: 'hi' } }), conv(3, 'DIRECT'));
            await vi.advanceTimersByTimeAsync(11_000);
            expect(await pending).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });
});
