// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/src/store/useAuthStore';
import { useConversations } from './useConversations';

const server = vi.hoisted(() => ({ fail: false, hasMore: false }));
vi.mock('@/src/lib/axios', () => ({
    default: {
        get: vi.fn(async (url: string) => {
            if (server.fail) throw new Error('offline');
            const archived = url.includes('archived=true');
            return { data: { conversations: archived ? [] : [{ id: 5, type: 'DIRECT', members: [], unreadCount: 0 }], hasMore: archived ? false : server.hasMore } };
        }),
    },
}));
vi.mock('@/src/hooks/useMessaging', () => ({ useMessaging: () => null, inboxFor: () => null }));
vi.mock('@/src/hooks/useInbox', () => ({ useInbox: () => undefined }));
vi.mock('@/src/lib/cryptoDb', () => ({ loadLatestPayload: vi.fn(async () => null) }));

afterEach(() => {
    server.fail = false;
    server.hasMore = false;
    act(() => { useAuthStore.setState({ accessToken: null }); });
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
