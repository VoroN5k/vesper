// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useNavState } from './useNavState';

afterEach(cleanup);

function at(url: string) {
    window.history.replaceState(null, '', url);
}

describe('useNavState', () => {
    it('a deep link gets the list below it, so Back returns to the list', async () => {
        at('/chat?c=7');
        const before = window.history.length;
        const { result } = renderHook(() => useNavState());
        expect(result.current.nav.convId).toBe(7);
        expect(window.history.length).toBe(before + 1);
        expect(window.location.search).toBe('?c=7');

        act(() => { window.history.back(); });
        await waitFor(() => expect(result.current.nav.convId).toBeNull());
        expect(window.location.pathname).toBe('/chat');
        expect(window.location.search).toBe('');
    });

    it('a deep link to a settings section gets Settings and the list below it', async () => {
        at('/chat?tab=settings&s=devices');
        const { result } = renderHook(() => useNavState());
        expect(result.current.nav).toEqual({ tab: 'settings', convId: null, section: 'devices' });

        act(() => { window.history.back(); });
        await waitFor(() => expect(result.current.nav.section).toBeNull());
        expect(result.current.nav.tab).toBe('settings');

        act(() => { window.history.back(); });
        await waitFor(() => expect(result.current.nav.tab).toBe('chats'));
        expect(window.location.search).toBe('');
    });

    it("does not copy Next.js router state, so Next's patched pushState syncs its URL", () => {
        // Next skips its URL sync when the state carries __NA/_N; router.refresh() (language
        // switch) then restores the stale URL and drops the open screen.
        window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: {}, other: 1 }, '', '/chat');
        const { result } = renderHook(() => useNavState());
        act(() => result.current.push({ tab: 'settings', convId: null, section: null }));
        const state = window.history.state as Record<string, unknown>;
        expect(state.__NA).toBeUndefined();
        expect(state.__PRIVATE_NEXTJS_INTERNALS_TREE).toBeUndefined();
        expect(state.__vesperNav).toBe(true);
        act(() => result.current.replace({ tab: 'contacts', convId: null, section: null }));
        expect((window.history.state as Record<string, unknown>).__NA).toBeUndefined();
    });

    it('marks a Back that the browser already animated (iOS swipe back), so the shell skips its own slide', async () => {
        at('/chat?c=3');
        const { result } = renderHook(() => useNavState());
        expect(result.current.instant).toBe(false);
        act(() => {
            window.history.replaceState({ __vesperNav: true }, '', '/chat');
            const e = new PopStateEvent('popstate', { state: window.history.state });
            Object.defineProperty(e, 'hasUAVisualTransition', { value: true });
            window.dispatchEvent(e);
        });
        await waitFor(() => expect(result.current.nav.convId).toBeNull());
        expect(result.current.instant).toBe(true);

        act(() => result.current.push({ tab: 'chats', convId: 3, section: null }));
        expect(result.current.instant).toBe(false);
    });

    it('a plain Back keeps the animation', async () => {
        at('/chat?c=4');
        const { result } = renderHook(() => useNavState());
        act(() => { window.history.back(); });
        await waitFor(() => expect(result.current.nav.convId).toBeNull());
        expect(result.current.instant).toBe(false);
    });

    it('push adds a history entry and updates the state', async () => {
        at('/chat');
        const { result } = renderHook(() => useNavState());
        act(() => result.current.push({ tab: 'chats', convId: 3, section: null }));
        expect(window.location.search).toBe('?c=3');
        expect(result.current.nav.convId).toBe(3);
        // jsdom shares one history across tests, so check the entry by going back to it.
        act(() => { window.history.back(); });
        await waitFor(() => expect(result.current.nav.convId).toBeNull());
    });

    it('replace does not add a history entry', () => {
        at('/chat?c=3');
        const { result } = renderHook(() => useNavState());
        const before = window.history.length;
        act(() => result.current.replace({ tab: 'chats', convId: null, section: null }));
        expect(window.history.length).toBe(before);
        expect(result.current.nav.convId).toBeNull();
        expect(window.location.search).toBe('');
    });

    it('the root list on load pushes nothing', () => {
        at('/chat');
        const before = window.history.length;
        renderHook(() => useNavState());
        expect(window.history.length).toBe(before);
    });

    it('pushing the current state again adds nothing', () => {
        at('/chat');
        const { result } = renderHook(() => useNavState());
        act(() => result.current.push({ tab: 'contacts', convId: null, section: null }));
        const before = window.history.length;
        act(() => result.current.push({ tab: 'contacts', convId: null, section: null }));
        expect(window.history.length).toBe(before);
    });
});
