'use client';

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { buildNavSearch, navPath, parseNavState, sameNav, type NavState } from '@/src/lib/ui/navState';

// The shell's navigation lives in the URL of /chat. We use the History API directly (Next.js keeps
// useSearchParams in sync with pushState/replaceState), so switching screens never waits for the server.

const NAV_EVENT = 'vesper:nav';
const MARK = '__vesperNav';
const PATH = '/chat';

// True when the last screen change was a Back/Forward the browser already animated itself (iOS
// Safari's edge swipe, Android's back gesture): the shell then skips its own slide, otherwise the
// chat would slide out a second time. `hasUAVisualTransition` is Baseline 2026 (Safari 18+).
let uaAnimated = false;

function subscribe(cb: () => void) {
    const onChange = (e: Event) => {
        uaAnimated = e instanceof PopStateEvent && (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true;
        cb();
    };
    window.addEventListener('popstate', onChange);
    window.addEventListener(NAV_EVENT, onChange);
    return () => {
        window.removeEventListener('popstate', onChange);
        window.removeEventListener(NAV_EVENT, onChange);
    };
}

const getSnapshot = () => window.location.search;
const getServerSnapshot = () => '';
const getUaAnimated = () => uaAnimated;
const getServerUaAnimated = () => false;

function write(method: 'pushState' | 'replaceState', next: NavState) {
    // Only our mark: Next.js patches pushState/replaceState and adds its own router state itself.
    // Copying its keys (__NA) makes Next skip syncing its URL, so a later router.refresh() (the
    // language switch) would restore the stale URL and close the open screen.
    window.history[method]({ [MARK]: true }, '', PATH + buildNavSearch(next));
    window.dispatchEvent(new Event(NAV_EVENT));
}

export function useNavState(): {
    nav: NavState;
    push: (next: NavState) => void;
    replace: (next: NavState) => void;
    back: () => void;
    /** The last change was already animated by the browser: show it without our own transition. */
    instant: boolean;
} {
    const search = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
    const instant = useSyncExternalStore(subscribe, getUaAnimated, getServerUaAnimated);
    const nav = useMemo(() => parseNavState(search), [search]);

    // A deep link or reload (`/chat?c=5`) has no entries below it, so Back would leave the app.
    // Put the screens above the root underneath once (list → tab → section → chat); entries we
    // wrote ourselves carry MARK and are left alone.
    useEffect(() => {
        const state = window.history.state as Record<string, unknown> | null;
        if (state?.[MARK]) return;
        const [root, ...rest] = navPath(parseNavState(window.location.search));
        if (rest.length === 0) return;
        write('replaceState', root);
        for (const step of rest) write('pushState', step);
    }, []);

    const push = useCallback((next: NavState) => {
        if (sameNav(next, parseNavState(window.location.search))) return;
        write('pushState', next);
    }, []);

    const replace = useCallback((next: NavState) => { write('replaceState', next); }, []);
    const back = useCallback(() => { window.history.back(); }, []);

    return { nav, push, replace, back, instant };
}
