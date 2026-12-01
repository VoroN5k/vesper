'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { animate, useMotionValue, type MotionValue } from 'framer-motion';
import { lockAxis, rubberBand, startsAtEdge, tabSwipeResult } from '@/src/lib/ui/gestures';
import type { Tab } from '@/src/lib/ui/navState';

// Horizontal touch swipes of the mobile shell: between tabs, and from an open chat back to the list.
// Touch and pen only (a mouse drag selects text). The layer keeps `touch-action: pan-y`, so vertical
// scrolling stays with the browser and only horizontal moves reach us.

type Dir = -1 | 1; // -1: finger moved right (previous tab / back), 1: moved left (next tab)

export interface SwipeHandlers {
    onPointerDown: (e: ReactPointerEvent) => void;
    onPointerMove: (e: ReactPointerEvent) => void;
    onPointerUp: (e: ReactPointerEvent) => void;
    onPointerCancel: (e: ReactPointerEvent) => void;
}

interface Opts {
    enabled: boolean;
    canGo: (dir: Dir) => boolean;
    onCommit: (dir: Dir) => void;
    /** A drag towards a blocked direction: resist (tab at the end) or ignore (left swipe on a chat). */
    blocked: 'rubber' | 'ignore';
    /** After a commit: snap back to 0 (tabs: the new screen fades in) or finish the slide off the
     *  screen first and commit when it is there (swipe back: the chat then leaves without a second move). */
    afterCommit: 'reset' | 'slide-out';
}

interface Gesture {
    id: number; x0: number; y0: number; width: number; locked: boolean;
    lastX: number; lastT: number; prevX: number; prevT: number;
}

/** The viewport width, safe during server rendering (motion transforms run while rendering). */
export const screenWidth = (): number => (typeof window === 'undefined' ? 1 : Math.max(1, window.innerWidth));

const SPRING = { type: 'spring', stiffness: 420, damping: 40 } as const;

function useHorizontalSwipe(opts: Opts): { handlers: SwipeHandlers; x: MotionValue<number> } {
    const x = useMotionValue(0);
    const o = useRef(opts);
    useEffect(() => { o.current = opts; });
    const g = useRef<Gesture | null>(null);

    // A gesture in progress ends when the swipe is switched off (e.g. the chat closed). The offset
    // is reset only when it is switched on again (the next chat opens), never while a chat that was
    // swiped away is still leaving.
    useEffect(() => {
        if (opts.enabled) x.set(0);
        else g.current = null;
    }, [opts.enabled, x]);

    const handlers = useMemo<SwipeHandlers>(() => {
        const reset = () => { g.current = null; animate(x, 0, SPRING); };
        return {
            onPointerDown: (e) => {
                if (!o.current.enabled || e.pointerType === 'mouse') return;
                // React events bubble out of portals (image viewer, dialogs, menus) to this layer;
                // only touches on the layer's own DOM count.
                if (!(e.currentTarget as Node).contains(e.target as Node)) return;
                const width = screenWidth();
                if (startsAtEdge(e.clientX, width)) return;
                if (e.target instanceof Element && e.target.closest('[data-swipe-ignore]')) return;
                const now = performance.now();
                x.set(0);
                g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, width, locked: false,
                    lastX: e.clientX, lastT: now, prevX: e.clientX, prevT: now };
            },
            onPointerMove: (e) => {
                const s = g.current;
                if (!s || e.pointerId !== s.id) return;
                const dx = e.clientX - s.x0;
                if (!s.locked) {
                    const axis = lockAxis(dx, e.clientY - s.y0);
                    if (axis === null) return;
                    if (axis === 'y') { g.current = null; return; }
                    s.locked = true;
                }
                s.prevX = s.lastX; s.prevT = s.lastT;
                s.lastX = e.clientX; s.lastT = performance.now();
                const dir: Dir = dx < 0 ? 1 : -1;
                if (o.current.canGo(dir)) x.set(dx);
                else x.set(o.current.blocked === 'rubber' ? rubberBand(dx, 0) : 0);
            },
            onPointerUp: (e) => {
                const s = g.current;
                if (!s || e.pointerId !== s.id) return;
                if (!s.locked) { g.current = null; return; }
                const dx = e.clientX - s.x0;
                const dt = (s.lastT - s.prevT) / 1000;
                const v = dt > 0 ? (s.lastX - s.prevX) / dt : 0;
                const result = tabSwipeResult(dx, s.width, v);
                g.current = null;
                if (result !== 0 && o.current.canGo(result)) {
                    if (o.current.afterCommit === 'reset') {
                        o.current.onCommit(result);
                        x.set(0);
                    } else {
                        const commit = o.current.onCommit;
                        void animate(x, result * -s.width, { type: 'tween', duration: 0.16, ease: 'easeOut' })
                            .then(() => commit(result));
                    }
                    return;
                }
                reset();
            },
            onPointerCancel: () => { if (g.current) reset(); },
        };
    }, [x]);

    return { handlers, x };
}

/** The tab bar's order, left to right (navState.TABS is in URL-default order). */
const TAB_ORDER: readonly Tab[] = ['contacts', 'chats', 'settings'];

/** Swipe between Contacts · Chats · Settings. */
export function useTabSwipe(opts: { tab: Tab; enabled: boolean; onSwitch: (tab: Tab) => void }) {
    const i = TAB_ORDER.indexOf(opts.tab);
    return useHorizontalSwipe({
        enabled: opts.enabled,
        canGo: (dir) => TAB_ORDER[i + dir] !== undefined,
        onCommit: (dir) => opts.onSwitch(TAB_ORDER[i + dir]),
        blocked: 'rubber',
        afterCommit: 'reset',
    });
}

/** Swipe an open chat to the right to go back to the list (the iOS home-screen app has no browser back gesture). */
export function useSwipeBack(opts: { enabled: boolean; onBack: () => void }) {
    return useHorizontalSwipe({
        enabled: opts.enabled,
        canGo: (dir) => dir === -1,
        onCommit: () => opts.onBack(),
        blocked: 'ignore',
        afterCommit: 'slide-out',
    });
}
