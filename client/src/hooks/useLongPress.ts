'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

export interface PressPoint { clientX: number; clientY: number }

export interface LongPressHandlers {
    onPointerDown: (e: ReactPointerEvent) => void;
    onPointerMove: (e: ReactPointerEvent) => void;
    onPointerUp: (e: ReactPointerEvent) => void;
    onPointerCancel: (e: ReactPointerEvent) => void;
    onContextMenu: (e: ReactMouseEvent) => void;
    /** True once right after a long-press fired: lets the caller swallow the click that ends it. */
    wasLongPress: () => boolean;
}

/**
 * Long-press on touch (timer, cancelled by movement such as a scroll) and right-click on mouse.
 * Targets should also carry the `.no-callout` class so iOS does not select text or show its callout.
 */
export function useLongPress(
    onLongPress: (p: PressPoint) => void,
    opts: { delayMs?: number; moveTolerancePx?: number } = {},
): LongPressHandlers {
    const delayMs = opts.delayMs ?? 450;
    const tolerance = opts.moveTolerancePx ?? 8;
    const cb = useRef(onLongPress);
    useEffect(() => { cb.current = onLongPress; }, [onLongPress]);

    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const start = useRef<PressPoint | null>(null);
    const fired = useRef(false);

    const clear = useCallback(() => {
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
        start.current = null;
    }, []);

    useEffect(() => clear, [clear]);

    const onPointerDown = useCallback((e: ReactPointerEvent) => {
        clear();
        fired.current = false;
        if (e.pointerType === 'mouse') return;
        const p = { clientX: e.clientX, clientY: e.clientY };
        start.current = p;
        timer.current = setTimeout(() => {
            timer.current = null;
            start.current = null;
            fired.current = true;
            navigator.vibrate?.(10);
            cb.current(p);
        }, delayMs);
    }, [clear, delayMs]);

    const onPointerMove = useCallback((e: ReactPointerEvent) => {
        const s = start.current;
        if (!s) return;
        if (Math.hypot(e.clientX - s.clientX, e.clientY - s.clientY) > tolerance) clear();
    }, [clear, tolerance]);

    const onContextMenu = useCallback((e: ReactMouseEvent) => {
        e.preventDefault();
        // On touch devices the browser sends contextmenu after our own timer already fired.
        if (fired.current) return;
        clear();
        cb.current({ clientX: e.clientX, clientY: e.clientY });
    }, [clear]);

    const wasLongPress = useCallback(() => {
        const v = fired.current;
        fired.current = false;
        return v;
    }, []);

    return useMemo(() => ({
        onPointerDown, onPointerMove, onPointerUp: clear, onPointerCancel: clear, onContextMenu, wasLongPress,
    }), [onPointerDown, onPointerMove, clear, onContextMenu, wasLongPress]);
}
