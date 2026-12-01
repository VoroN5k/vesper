// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/src/store/useAuthStore';
import { useConversations } from './useConversations';

const server = vi.hoisted(() => ({ fail: false, hasMore: false }));
vi.mock('@/src/lib/axios', () => ({
    default: {
        get: vi.fn(async (url: string) => {
            if (server.fail) throw new Error('offline');
            const archived = url.includes('archived=true');
            const dm = { id: 5, type: 'DIRECT', isOnline: false, unreadCount: 0, members: [
                { userId: 1, user: { id: 1, nickname: 'alice', isOnline: true } },
                { userId: 2, user: { id: 2, nickname: 'bob', isOnline: false } },
            ] };
            return { data: { conversations: archived ? [] : [dm], hasMore: archived ? false : server.hasMore } };
        }),
    },
}));
vi.mock('@/src/hooks/useMessaging', () => ({ useMessaging: () => null, inboxFor: () => null }));
vi.mock('@/src/hooks/useInbox', () => ({ useInbox: () => undefined }));
vi.mock('@/src/lib/cryptoDb', () => ({ loadLatestPayload: vi.fn(async () => null) }));

afterEach(() => {
    server.fail = false;
    server.hasMore = false;
    act(() => { useAuthStore.setState({ accessToken: null, user: null }); });
});

function fakeSocket() {
    const handlers = new Map<string, (data: unknown) => void>();
    const socket = {
        on: vi.fn((e: string, h: (data: unknown) => void) => { handlers.set(e, h); }),
        off: vi.fn(), emit: vi.fn(),
    } as unknown as Socket;
    return { socket, fire: (e: string, data: unknown) => handlers.get(e)?.(data) };
}

describe('useConversations presence', () => {
    async function mountAsAlice() {
        const { socket, fire } = fakeSocket();
        act(() => { useAuthStore.setState({ user: { id: 1, nickname: 'alice' } as never }); });
        const hook = renderHook(() => useConversations(socket));
        act(() => { useAuthStore.setState({ accessToken: 'tok' }); });
        await waitFor(() => expect(hook.result.current.hasLoaded).toBe(true));
        return { hook, fire };
    }

    it("my own socket coming online does not mark my chat partners online", async () => {
        const { hook, fire } = await mountAsAlice();
        act(() => fire('userStatusChanged', { userId: 1, isOnline: true }));
        expect(hook.result.current.conversations[0].isOnline).toBe(false);
    });

    it("the partner's status changes the chat", async () => {
        const { hook, fire } = await mountAsAlice();
        act(() => fire('userStatusChanged', { userId: 2, isOnline: true }));
        expect(hook.result.current.conversations[0].isOnline).toBe(true);
        expect(hook.result.current.conversations[0].members[1].user.isOnline).toBe(true);
    });
});

describe('useConversations hasLoaded', () => {
    it('is false until the first fetch succeeds', async () => {
        const { result } = renderHook(() => useConversations(null));
        expect(result.current.hasLoaded).toBe(false);
        act(() => { useAuthStore.setState({ accessToken: 'tok' }); });
        await waitFor(() => expect(result.current.hasLoaded).toBe(true));
        expect(result.current.conversations.map(c => c.id)).toEqual([5]);
    });

    it('stays false when the fetch fails', async () => {
        server.fail = true;
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { result } = renderHook(() => useConversations(null));
        act(() => { useAuthStore.setState({ accessToken: 'tok' }); });
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.hasLoaded).toBe(false);
    });

    it('stays true during a refetch', async () => {
        const { result } = renderHook(() => useConversations(null));
        act(() => { useAuthStore.setState({ accessToken: 'tok' }); });
        await waitFor(() => expect(result.current.hasLoaded).toBe(true));
        let refetch!: Promise<void>;
        act(() => { refetch = result.current.fetchConversations(); });
        expect(result.current.isLoading).toBe(true);
        expect(result.current.hasLoaded).toBe(true);
        await act(async () => { await refetch; });
    });
});
