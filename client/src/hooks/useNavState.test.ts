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
