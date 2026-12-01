// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingMenu } from './ConvMenu';

afterEach(() => { cleanup(); vi.useRealTimers(); });

function resizeTo(width: number, height: number) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
    window.dispatchEvent(new Event('resize'));
}

function openMenu() {
    vi.useFakeTimers();
    resizeTo(390, 800);
    const onClose = vi.fn();
    render(<FloatingMenu at={{ clientX: 10, clientY: 10 }} items={[{ id: 'a', label: 'A', icon: null, onSelect: vi.fn() }]} onClose={onClose} />);
    act(() => { vi.runAllTimers(); }); // listeners attach on the next tick
    return onClose;
}

describe('FloatingMenu', () => {
    it('stays open when only the height changes (mobile address bar or keyboard)', () => {
        const onClose = openMenu();
        act(() => resizeTo(390, 640));
        expect(onClose).not.toHaveBeenCalled();
    });

    it('closes when the width changes (rotation, window resize)', () => {
        const onClose = openMenu();
        act(() => resizeTo(800, 390));
        expect(onClose).toHaveBeenCalled();
    });
});
