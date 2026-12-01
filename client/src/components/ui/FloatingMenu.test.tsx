// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingMenu } from './FloatingMenu';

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

    it('renders a header above the items (e.g. quick reactions)', () => {
        render(<FloatingMenu at={{ clientX: 10, clientY: 10 }} header={<div>HEADER</div>}
                             items={[{ id: 'a', label: 'A', icon: null, onSelect: vi.fn() }]} onClose={vi.fn()} />);
        const menu = screen.getByRole('menu');
        expect(menu.textContent).toBe('HEADERA');
    });

    it('stays inside the window even when opened from a point outside it', () => {
        resizeTo(390, 800);
        render(<FloatingMenu at={{ clientX: 1000, clientY: 2000 }} items={[{ id: 'a', label: 'A', icon: null, onSelect: vi.fn() }]} onClose={vi.fn()} />);
        const menu = screen.getByRole('menu');
        expect(parseFloat(menu.style.top)).toBeLessThanOrEqual(800 - 8);
        expect(parseFloat(menu.style.left)).toBeLessThanOrEqual(390 - 8);
    });

    it('cannot be text-selected (on iOS the long-press that opened it keeps going over the items)', () => {
        render(<FloatingMenu at={{ clientX: 10, clientY: 10 }} items={[{ id: 'a', label: 'A', icon: null, onSelect: vi.fn() }]} onClose={vi.fn()} />);
        expect(screen.getByRole('menu').className).toContain('no-callout');
    });
});
