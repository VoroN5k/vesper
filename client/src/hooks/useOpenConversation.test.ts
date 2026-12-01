// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ListStatus, NavState } from '@/src/lib/ui/navState';
import { useOpenConversation } from './useOpenConversation';

type Conv = { id: number; name?: string };
const AT_5: NavState = { tab: 'chats', convId: 5, section: null };
const NOT_LOADED: ListStatus = { loading: false, hasLoaded: false, hasMore: false };
const LOADING_FIRST: ListStatus = { loading: true, hasLoaded: false, hasMore: false };
const LOADED: ListStatus = { loading: false, hasLoaded: true, hasMore: false };
const REFETCHING: ListStatus = { loading: true, hasLoaded: true, hasMore: false };

function mount(initial: { list: Conv[]; status: ListStatus }) {
    const replace = vi.fn();
    const hook = renderHook(
        ({ list, status }: { list: Conv[]; status: ListStatus }) => useOpenConversation(AT_5, list, status, replace),
        { initialProps: initial },
    );
    return { hook, replace };
}

describe('useOpenConversation', () => {
    it('a deep link to ?c=5 survives the first load and opens the chat', () => {
        const { hook, replace } = mount({ list: [], status: NOT_LOADED });
        expect(hook.result.current).toBeNull();
        hook.rerender({ list: [], status: LOADING_FIRST });
        expect(hook.result.current).toBeNull();
        const conv = { id: 5 };
        hook.rerender({ list: [conv], status: LOADED });
        expect(hook.result.current).toBe(conv);
        expect(replace).not.toHaveBeenCalled();
    });

    it('the open chat stays open while the list refetches', () => {
        const list = [{ id: 5, name: 'Bob' }];
        const { hook, replace } = mount({ list, status: LOADED });
        expect(hook.result.current?.id).toBe(5);
        hook.rerender({ list, status: REFETCHING });
        expect(hook.result.current?.id).toBe(5);
        const fresh = [{ id: 5, name: 'Bob 2' }];
        hook.rerender({ list: fresh, status: LOADED });
        expect(hook.result.current).toBe(fresh[0]);
        expect(replace).not.toHaveBeenCalled();
    });

    it('drops an id the user does not have once the whole list is loaded', () => {
        const { replace } = mount({ list: [{ id: 6 }], status: LOADED });
        expect(replace).toHaveBeenCalledWith({ tab: 'chats', convId: null, section: null });
    });

    it('keeps an id that may be on a page not loaded yet', () => {
        const { hook, replace } = mount({ list: [{ id: 6 }], status: { ...LOADED, hasMore: true } });
        expect(hook.result.current).toBeNull();
        expect(replace).not.toHaveBeenCalled();
    });
});
