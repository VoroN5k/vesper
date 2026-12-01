// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Socket } from 'socket.io-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NoRecipientDevices, type Messenger } from '@/src/lib/v4/messenger';
import { UserIdentityChangedError } from '@/src/lib/v4/directory';
import type { Inbox, InboxEvent } from '@/src/lib/v4/inbox';
import { useMessages } from './useMessages';

const server = vi.hoisted(() => ({ messages: [] as unknown[] }));
vi.mock('@/src/lib/axios', () => ({
    default: { get: vi.fn(async () => ({ data: { messages: server.messages, hasMore: false } })), post: vi.fn() },
}));
vi.mock('@/src/lib/cryptoDb', () => ({
    loadLatestPayload: vi.fn(async () => null), forgetPayload: vi.fn(async () => undefined), markPayloadExpiry: vi.fn(async () => undefined),
}));
vi.mock('@/src/lib/attachments', async (orig) => ({
    ...(await orig<typeof import('@/src/lib/attachments')>()),
    encryptAttachment: vi.fn(async () => ({ blob: new Blob(['enc']), key: btoa(String.fromCharCode(...new Uint8Array(44).fill(9))) })),
    uploadAttachment: vi.fn(async () => ({ fileUrl: '/storage/b/1/up-1', path: '1/up-1' })),
    releaseAttachment: vi.fn(),
}));

const CONV = 7;
const ME = 1;

function fakeSocket() {
    return { connected: true, emit: vi.fn(), on: vi.fn(), off: vi.fn() } as unknown as Socket & { emit: ReturnType<typeof vi.fn> };
}

function fakeMessenger(
    prepareSend: Messenger['prepareSend'],
    show: Messenger['show'] = vi.fn(async () => ({ ok: false, reason: 'no_key' }) as const),
): Messenger {
    return {
        prepareSend,
        prepareEdit: vi.fn(async () => ({ messageId: 1, content: 'v4:e', editSeq: 1 })),
        show,
        flushHistory: vi.fn(async () => undefined),
    } as unknown as Messenger;
}

const sealed = (over: Record<string, unknown> = {}) => ({
    conversationId: CONV, clientMsgId: 'b'.repeat(32), content: 'v4:x', envelopes: [{ deviceId: 2, ciphertext: 'e' }],
    historyEnvelope: 'h', senderDeviceId: 3, ...over,
}) as unknown as Awaited<ReturnType<Messenger['prepareSend']>>;

const serverMsg = (id: number, createdAt: string, over: Record<string, unknown> = {}) => ({
    id, conversationId: CONV, senderId: 2, senderDeviceId: 4, clientMsgId: String(id).padStart(32, '0'), editSeq: 0,
    content: 'v4:AAAA', envelopes: [], createdAt, deletedAt: null, editedAt: null, reactions: [], isRead: true, ...over,
});

const sent = (socket: ReturnType<typeof fakeSocket>) => socket.emit.mock.calls.filter(([e]) => e === 'sendMessage');

async function mount(messenger: Messenger, socket = fakeSocket()) {
    const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger));
    await waitFor(() => expect(hook.result.current.messages).toEqual([]));
    return { hook, socket };
}

describe('useMessages.sendMessage', () => {
    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });

    // Review fix (Important 7): a send that cannot be encrypted must leave the text with the caller.
    it('reports failure and emits nothing when encryption fails', async () => {
        const { hook, socket } = await mount(fakeMessenger(async () => { throw new Error('bundle signature does not verify'); }));
        let ok: boolean | undefined;
        await act(async () => { ok = await hook.result.current.sendMessage('hello'); });
        expect(ok).toBe(false);
        expect(hook.result.current.sendBlocked).toBe('failed');
        expect(sent(socket)).toHaveLength(0);
        expect(hook.result.current.messages).toHaveLength(0);
    });

    it('reports no_devices for a peer without devices', async () => {
        const { hook } = await mount(fakeMessenger(async () => { throw new NoRecipientDevices(); }));
        let ok: boolean | undefined;
        await act(async () => { ok = await hook.result.current.sendMessage('hello'); });
        expect(ok).toBe(false);
        expect(hook.result.current.sendBlocked).toBe('no_devices');
    });

    it('reports key_changed for a DM peer whose security key changed (QA S1)', async () => {
        const { hook, socket } = await mount(fakeMessenger(async () => { throw new UserIdentityChangedError(2); }));
        let ok: boolean | undefined;
        await act(async () => { ok = await hook.result.current.sendMessage('hello'); });
        expect(ok).toBe(false);
        expect(hook.result.current.sendBlocked).toBe('key_changed');
        expect(sent(socket)).toHaveLength(0);
    });

    it('names group members left out because their security key changed (QA S1)', async () => {
        const m = fakeMessenger(async () => sealed());
        (m as unknown as { keyChangedUsers: (c: number) => number[] }).keyChangedUsers = () => [3];
        const socket = fakeSocket();
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'GROUP', m));
        await waitFor(() => expect(hook.result.current.messages).toEqual([]));
        await act(async () => { await hook.result.current.sendMessage('hello'); });
        expect(hook.result.current.keyChangedMembers).toEqual([3]);
    });

    it('forgets the left-out members when another chat opens (QA S1)', async () => {
        const m = fakeMessenger(async () => sealed());
        (m as unknown as { keyChangedUsers: (c: number) => number[] }).keyChangedUsers = () => [3];
        const socket = fakeSocket();
        const hook = renderHook(({ conv }) => useMessages(conv, ME, socket, undefined, 'GROUP', m), { initialProps: { conv: CONV } });
        await waitFor(() => expect(hook.result.current.messages).toEqual([]));
        await act(async () => { await hook.result.current.sendMessage('hello'); });
        expect(hook.result.current.keyChangedMembers).toEqual([3]);
        hook.rerender({ conv: CONV + 1 });
        await waitFor(() => expect(hook.result.current.keyChangedMembers).toEqual([]));
    });

    it('a successful send emits once, returns true and clears an earlier failure', async () => {
        let fail = true;
        const { hook, socket } = await mount(fakeMessenger(async () => {
            if (fail) throw new Error('transient');
            return { conversationId: CONV, clientMsgId: 'a'.repeat(32), content: 'v4:x', envelopes: [], historyEnvelope: 'h', senderDeviceId: 3 } as unknown as Awaited<ReturnType<Messenger['prepareSend']>>;
        }));
        await act(async () => { await hook.result.current.sendMessage('first'); });
        expect(hook.result.current.sendBlocked).toBe('failed');
        fail = false;
        let ok: boolean | undefined;
        await act(async () => { ok = await hook.result.current.sendMessage('second'); });
        expect(ok).toBe(true);
        expect(sent(socket)).toHaveLength(1);
        expect(hook.result.current.sendBlocked).toBeNull();
        expect(hook.result.current.messages.map((m) => m.content)).toEqual(['second']);
    });
});

describe('useMessages attachments and self-destruct', () => {
    beforeEach(() => {
        server.messages = [];
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('sends a file as an encrypted upload with fileUrl and ttl', async () => {
        const prepare = vi.fn(async () => sealed());
        const { hook, socket } = await mount(fakeMessenger(prepare));
        const file = new File(['%PDF'], 'report.pdf', { type: 'application/pdf' });
        let ok: boolean | undefined;
        await act(async () => { ok = await hook.result.current.sendAttachment({ kind: 'file', file }, { ttl: 300 }); });
        expect(ok).toBe(true);
        const payload = (prepare.mock.calls[0] as unknown[])[1];
        expect(payload).toMatchObject({ v: 1, t: 'file', path: '1/up-1', name: 'report.pdf', mime: 'application/pdf', size: 4, ttl: 300 });
        const [[, emitted]] = sent(socket) as Array<[string, Record<string, unknown>]>;
        expect(emitted.fileUrl).toBe('/storage/b/1/up-1');
        expect(emitted.ttl).toBe(300);
        expect(JSON.stringify(emitted)).not.toContain('report.pdf');
    });

    it('does not send when the upload fails', async () => {
        const { uploadAttachment } = await import('@/src/lib/attachments');
        vi.mocked(uploadAttachment).mockRejectedValueOnce(new Error('Network error'));
        const prepare = vi.fn(async () => sealed());
        const { hook, socket } = await mount(fakeMessenger(prepare));
        let ok: boolean | undefined;
        await act(async () => {
            ok = await hook.result.current.sendAttachment({ kind: 'file', file: new File(['x'], 'a.txt', { type: 'text/plain' }) });
        });
        expect(ok).toBe(false);
        expect(sent(socket)).toHaveLength(0);
        expect(prepare).not.toHaveBeenCalled();
        expect(hook.result.current.uploadError).toBe('Network error');
        expect(hook.result.current.uploadProgress).toBeNull();
    });

    it('sends a sticker payload with its id', async () => {
        const prepare = vi.fn(async () => sealed());
        const { hook, socket } = await mount(fakeMessenger(prepare));
        await act(async () => { await hook.result.current.sendAttachment({ kind: 'sticker', id: 'ckx1a2b3c4d5e6f7g8h9i0j1' }); });
        expect((prepare.mock.calls[0] as unknown[])[1]).toEqual({ v: 1, t: 'sticker', id: 'ckx1a2b3c4d5e6f7g8h9i0j1' });
        const [[, emitted]] = sent(socket) as Array<[string, Record<string, unknown>]>;
        expect(emitted.fileUrl).toBeUndefined();
    });

    it('sends a voice message with duration and a byte waveform', async () => {
        const prepare = vi.fn(async () => sealed());
        const { hook } = await mount(fakeMessenger(prepare));
        const levels = Array.from({ length: 300 }, (_, i) => (i % 10) / 10);
        await act(async () => {
            await hook.result.current.sendAttachment({ kind: 'voice', blob: new Blob(['ogg']), mime: 'audio/webm', duration: 4.2, waveform: levels });
        });
        const payload = (prepare.mock.calls[0] as unknown[])[1] as { name: string; mime: string; meta: { duration: number; waveform: number[] } };
        expect(payload.mime).toBe('audio/webm');
        expect(payload.name).toBe('voice.webm');
        expect(payload.meta.duration).toBe(4.2);
        expect(payload.meta.waveform.length).toBeLessThanOrEqual(128);
        expect(payload.meta.waveform.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)).toBe(true);
    });

    it('hides an already expired message on load and forgets its cached payload', async () => {
        const { forgetPayload } = await import('@/src/lib/cryptoDb');
        server.messages = [serverMsg(41, new Date(Date.now() - 3_600_000).toISOString())];
        const show = vi.fn(async () => ({ ok: true, payload: { v: 1, t: 'text', body: 'secret', ttl: 30 } }) as const);
        const socket = fakeSocket();
        const messenger = fakeMessenger(vi.fn(), show);
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger));
        await waitFor(() => expect(hook.result.current.messages).toHaveLength(1));
        await waitFor(() => expect(hook.result.current.messages[0].deletedAt).toBeTruthy());
        expect(hook.result.current.messages[0].content).toBe('');
        expect(hook.result.current.messages[0]._payload).toBeUndefined();
        expect(forgetPayload).toHaveBeenCalledWith(41);
    });

    it('hides a ttl message at its deadline without a server event', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            server.messages = [serverMsg(42, new Date().toISOString())];
            const show = vi.fn(async () => ({ ok: true, payload: { v: 1, t: 'text', body: 'soon gone', ttl: 30 } }) as const);
            const socket = fakeSocket();
            const messenger = fakeMessenger(vi.fn(), show);
            const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger));
            await waitFor(() => expect(hook.result.current.messages[0]?.content).toBe('soon gone'));
            await act(async () => { vi.advanceTimersByTime(31_000); });
            expect(hook.result.current.messages[0].deletedAt).toBeTruthy();
            expect(hook.result.current.messages[0].content).toBe('');
            expect(socket.emit.mock.calls.filter(([e]) => e === 'deleteMessage')).toHaveLength(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('edit keeps ttl', async () => {
        server.messages = [serverMsg(43, new Date().toISOString(), { senderId: ME })];
        const show = vi.fn(async () => ({ ok: true, payload: { v: 1, t: 'text', body: 'old', ttl: 3600 } }) as const);
        const messenger = fakeMessenger(vi.fn(), show);
        const socket = fakeSocket();
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger));
        await waitFor(() => expect(hook.result.current.messages[0]?.content).toBe('old'));
        await act(async () => { await hook.result.current.editMessage(43, 'new'); });
        expect(vi.mocked(messenger.prepareEdit).mock.calls[0][2]).toEqual({ v: 1, t: 'text', body: 'new', ttl: 3600 });
    });

    it('records the deadline of a shown ttl message so a closed tab still forgets it', async () => {
        const { markPayloadExpiry } = await import('@/src/lib/cryptoDb');
        const createdAt = new Date().toISOString();
        server.messages = [serverMsg(44, createdAt)];
        const show = vi.fn(async () => ({ ok: true, payload: { v: 1, t: 'text', body: 'x', ttl: 300 } }) as const);
        const socket = fakeSocket();
        const messenger = fakeMessenger(vi.fn(), show);
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger));
        await waitFor(() => expect(hook.result.current.messages[0]?.content).toBe('x'));
        expect(markPayloadExpiry).toHaveBeenCalledWith(44, new Date(createdAt).getTime() + 300_000);
    });

    it('messageDeleted wipes the shown payload and forgets the cache', async () => {
        const { forgetPayload } = await import('@/src/lib/cryptoDb');
        vi.mocked(forgetPayload).mockClear();
        server.messages = [serverMsg(45, new Date().toISOString())];
        const show = vi.fn(async () => ({ ok: true, payload: { v: 1, t: 'text', body: 'secret', ttl: 3600 } }) as const);
        const handlers = new Map<string, (d: unknown) => void>();
        const socket = { connected: true, emit: vi.fn(), on: vi.fn((e: string, h: (d: unknown) => void) => { handlers.set(e, h); }), off: vi.fn() } as unknown as Socket;
        const messenger = fakeMessenger(vi.fn(), show);
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger));
        await waitFor(() => expect(hook.result.current.messages[0]?.content).toBe('secret'));
        await act(async () => { handlers.get('messageDeleted')!({ messageId: 45, conversationId: CONV }); });
        expect(hook.result.current.messages[0].deletedAt).toBeTruthy();
        expect(hook.result.current.messages[0].content).toBe('');
        expect(hook.result.current.messages[0]._payload).toBeUndefined();
        expect(forgetPayload).toHaveBeenCalledWith(45);
    });
});

describe('useMessages with the inbox (plan 5c)', () => {
    type Listener = (e: InboxEvent) => void;
    function fakeInbox(over: Partial<Record<'push' | 'open', unknown>> = {}) {
        const listeners = new Set<Listener>();
        const inbox = {
            push: vi.fn(async (_c: unknown, m: { id: number; editSeq: number }) => ({
                conversationId: CONV, messageId: m.id, editSeq: m.editSeq, state: 'ok', shown: { ok: true, payload: { v: 1, t: 'text', body: 'from inbox' } },
            })),
            waitFor: vi.fn(async () => undefined),
            open: vi.fn(async (_c: unknown, m: { id: number; editSeq: number }) => ({
                conversationId: CONV, messageId: m.id, editSeq: m.editSeq, state: 'waiting', shown: { ok: false, reason: 'no_key' },
            })),
            subscribe: vi.fn((fn: Listener) => { listeners.add(fn); return () => listeners.delete(fn); }),
            ...over,
        };
        return { inbox: inbox as unknown as Inbox, fire: (e: InboxEvent) => listeners.forEach((fn) => fn(e)) };
    }

    it('socket message in the open chat renders the inbox result without a second decrypt', async () => {
        server.messages = [];
        const socket = fakeSocket();
        const show = vi.fn(async () => ({ ok: false, reason: 'no_key' }) as const);
        const messenger = fakeMessenger(vi.fn(), show);
        const { inbox } = fakeInbox();
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger, inbox));
        await waitFor(() => expect(inbox.waitFor).toHaveBeenCalled());
        const onMessage = (socket.on as ReturnType<typeof vi.fn>).mock.calls.find(([e]) => e === 'onMessage')![1];
        await act(async () => { await onMessage(serverMsg(50, new Date().toISOString())); });
        await waitFor(() => expect(hook.result.current.messages.map((m) => m.content)).toEqual(['from inbox']));
        expect(show).not.toHaveBeenCalled();
        expect(inbox.push).toHaveBeenCalledTimes(1);
    });

    it('a waiting bubble turns into the message on an inbox ok event', async () => {
        server.messages = [serverMsg(60, new Date().toISOString())];
        const messenger = fakeMessenger(vi.fn());
        const { inbox, fire } = fakeInbox();
        const socket = fakeSocket();
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger, inbox));
        await waitFor(() => expect(hook.result.current.messages[0]?._decryptState).toBe('waiting'));
        act(() => fire({ conversationId: CONV, messageId: 60, editSeq: 0, state: 'ok', shown: { ok: true, payload: { v: 1, t: 'text', body: 'repaired' } } }));
        await waitFor(() => expect(hook.result.current.messages[0].content).toBe('repaired'));
        expect(hook.result.current.messages[0]._undecryptable).toBeUndefined();
    });
});

describe('useMessages after a reconnect (Codex QA #1)', () => {
    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });

    it('the open chat shows messages, edits and deletions it missed while the socket was down', async () => {
        const api = (await import('@/src/lib/axios')).default;
        const t0 = new Date(Date.now() - 60_000).toISOString();
        const page = [serverMsg(1, t0, { content: 'one' }), serverMsg(2, t0, { content: 'two' }), serverMsg(3, t0, { content: 'three' })];
        const urls: string[] = [];
        vi.mocked(api.get).mockImplementation(async (url: string) => {
            urls.push(url);
            if (url.includes('?after=3')) return { data: { messages: [serverMsg(4, new Date().toISOString(), { content: 'missed' })] } };
            if (url.includes('/changes?since=')) {
                return { data: { serverTime: new Date().toISOString(), messages: [serverMsg(1, t0, { content: 'one edited', editedAt: new Date().toISOString() })], deletedIds: [2] } };
            }
            return { data: { messages: page, hasMore: false } };
        });
        const show = vi.fn(async (_c: unknown, m: { content: string }) => ({ ok: true, payload: { v: 1, t: 'text', body: m.content } }) as const);
        const socket = fakeSocket();
        const messenger = fakeMessenger(vi.fn(), show as unknown as Messenger['show']);
        const hook = renderHook(() => useMessages(CONV, ME, socket, undefined, 'DIRECT', messenger));
        await waitFor(() => expect(hook.result.current.messages).toHaveLength(3));

        // socket.io fires 'connect' again on the same socket after a reconnect.
        const onConnect = (socket.on as ReturnType<typeof vi.fn>).mock.calls.filter(([e]) => e === 'connect').map(([, h]) => h as () => void);
        await act(async () => { onConnect.forEach((h) => h()); });

        await waitFor(() => expect(hook.result.current.messages.map((m) => [m.id, m.content])).toEqual([
            [1, 'one edited'], [2, ''], [3, 'three'], [4, 'missed'],
        ]));
        expect(urls).toContain(`/conversations/${CONV}/messages/changes?since=${encodeURIComponent(t0)}&take=100`);
        expect(socket.emit).toHaveBeenCalledWith('markAsRead', { conversationId: CONV });
        vi.mocked(api.get).mockImplementation(async () => ({ data: { messages: server.messages, hasMore: false } }));
    });
});
