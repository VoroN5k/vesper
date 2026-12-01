// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBackToClose } from './useBackToClose';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); });

const opened = (onClose = vi.fn()) => {
    const hook = renderHook(() => useBackToClose(onClose));
    act(() => { vi.runAllTimers(); });
    return { onClose, ...hook };
};

describe('useBackToClose', () => {
    // Without its own history entry, Back (iOS edge swipe, Android back button) closed the whole chat
    // behind an open photo instead of the photo.
    it('adds a history entry on the same URL while open', () => {
        const before = window.history.length;
        const url = window.location.href;
        opened();
        expect(window.history.length).toBe(before + 1);
        expect(window.location.href).toBe(url);
    });

    it('Back closes it', async () => {
        const { onClose } = opened();
        vi.useRealTimers();
        window.history.back();
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    it('closing it another way takes its entry back off the history', async () => {
        const { onClose, unmount } = opened();
        const spy = vi.spyOn(window.history, 'back');
        unmount();
        expect(spy).toHaveBeenCalledTimes(1);
        expect(onClose).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    // React StrictMode mounts, unmounts and mounts again: the first mount must not leave an entry.
    it('a mount that is undone at once leaves the history alone', () => {
        const before = window.history.length;
        const spy = vi.spyOn(window.history, 'back');
        const { unmount } = renderHook(() => useBackToClose(vi.fn()));
        unmount();
        act(() => { vi.runAllTimers(); });
        expect(window.history.length).toBe(before);
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });
});
