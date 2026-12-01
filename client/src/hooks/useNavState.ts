'use client';

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { buildNavSearch, navPath, parseNavState, sameNav, type NavState } from '@/src/lib/ui/navState';

// The shell's navigation lives in the URL of /chat. We use the History API directly (Next.js keeps
// useSearchParams in sync with pushState/replaceState), so switching screens never waits for the server.

const NAV_EVENT = 'vesper:nav';
const MARK = '__vesperNav';
const PATH = '/chat';

function subscribe(cb: () => void) {
    window.addEventListener('popstate', cb);
    window.addEventListener(NAV_EVENT, cb);
    return () => {
        window.removeEventListener('popstate', cb);
        window.removeEventListener(NAV_EVENT, cb);
    };
}

const getSnapshot = () => window.location.search;
const getServerSnapshot = () => '';

function write(method: 'pushState' | 'replaceState', next: NavState) {
    const prev = window.history.state as Record<string, unknown> | null;
    window.history[method]({ ...(prev ?? {}), [MARK]: true }, '', PATH + buildNavSearch(next));
    window.dispatchEvent(new Event(NAV_EVENT));
}

export function useNavState(): {
    nav: NavState;
    push: (next: NavState) => void;
    replace: (next: NavState) => void;
    back: () => void;
} {
    const search = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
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

    return { nav, push, replace, back };
}
