// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLongPress } from './useLongPress';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const pe = (type: string, x = 10, y = 10, pointerType = 'touch') =>
    ({ type, clientX: x, clientY: y, pointerType, isPrimary: true, button: 0 }) as unknown as ReactPointerEvent;

function setup() {
    const fn = vi.fn();
    const { result } = renderHook(() => useLongPress(fn));
    return { fn, h: result.current };
}

describe('useLongPress', () => {
    it('fires once after 450 ms of a still touch', () => {
        const { fn, h } = setup();
        h.onPointerDown(pe('pointerdown'));
        vi.advanceTimersByTime(449);
        expect(fn).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(fn).toHaveBeenCalledTimes(1);
        expect(fn).toHaveBeenCalledWith({ clientX: 10, clientY: 10 });
        vi.advanceTimersByTime(1000);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it('moving more than 8 px (a scroll) cancels it', () => {
        const { fn, h } = setup();
        h.onPointerDown(pe('pointerdown'));
        h.onPointerMove(pe('pointermove', 10, 22));
        vi.advanceTimersByTime(500);
        expect(fn).not.toHaveBeenCalled();
    });

    it('small jitter does not cancel it', () => {
        const { fn, h } = setup();
        h.onPointerDown(pe('pointerdown'));
        h.onPointerMove(pe('pointermove', 13, 14));
        vi.advanceTimersByTime(450);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it('releasing early or cancelling does not fire', () => {
        const { fn, h } = setup();
        h.onPointerDown(pe('pointerdown'));
        vi.advanceTimersByTime(200);
        h.onPointerUp(pe('pointerup'));
        h.onPointerDown(pe('pointerdown'));
        h.onPointerCancel(pe('pointercancel'));
        vi.advanceTimersByTime(1000);
        expect(fn).not.toHaveBeenCalled();
    });

    it('a mouse press never starts the timer', () => {
        const { fn, h } = setup();
        h.onPointerDown(pe('pointerdown', 10, 10, 'mouse'));
        vi.advanceTimersByTime(1000);
        expect(fn).not.toHaveBeenCalled();
    });

    it('right-click fires immediately and prevents the browser menu', () => {
        const { fn, h } = setup();
        const preventDefault = vi.fn();
        h.onContextMenu({ clientX: 5, clientY: 6, preventDefault } as unknown as ReactMouseEvent);
        expect(fn).toHaveBeenCalledWith({ clientX: 5, clientY: 6 });
        expect(preventDefault).toHaveBeenCalled();
    });

    it('the context menu that follows a touch long-press does not fire twice', () => {
        const { fn, h } = setup();
        h.onPointerDown(pe('pointerdown'));
        vi.advanceTimersByTime(450);
        const preventDefault = vi.fn();
        h.onContextMenu({ clientX: 10, clientY: 10, preventDefault } as unknown as ReactMouseEvent);
        expect(fn).toHaveBeenCalledTimes(1);
        expect(preventDefault).toHaveBeenCalled();
    });

    it('wasLongPress() lets the caller ignore the click that ends a long-press', () => {
        const { h } = setup();
        h.onPointerDown(pe('pointerdown'));
        vi.advanceTimersByTime(450);
        h.onPointerUp(pe('pointerup'));
        expect(h.wasLongPress()).toBe(true);
        expect(h.wasLongPress()).toBe(false);
    });
});
