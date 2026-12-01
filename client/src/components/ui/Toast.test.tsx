// @vitest-environment jsdom
import { act, cleanup, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from './Toast';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const mount = () => renderHook(() => useToast(), { wrapper: ToastProvider }).result;

describe('Toast', () => {
    it('shows the text and hides it after 2500 ms', async () => {
        vi.useFakeTimers();
        const show = mount();
        act(() => show.current('Forwarded'));
        expect(screen.getByRole('status').textContent).toBe('Forwarded');
        act(() => { vi.advanceTimersByTime(2600); });
        await act(async () => { await vi.runAllTimersAsync(); });
        expect(screen.queryByText('Forwarded')).toBeNull();
    });

    it('a new toast replaces the shown one', () => {
        const show = mount();
        act(() => show.current('first'));
        act(() => show.current('second'));
        expect(screen.queryByText('first')).toBeNull();
        expect(screen.getByRole('status').textContent).toBe('second');
    });

    it('useToast outside the provider is a no-op', () => {
        const show = renderHook(() => useToast()).result;
        expect(() => act(() => show.current('nobody listens'))).not.toThrow();
    });
});
