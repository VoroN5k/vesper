'use client';

import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 768px)';

function subscribe(cb: () => void) {
    const mql = window.matchMedia(QUERY);
    mql.addEventListener('change', cb);
    return () => mql.removeEventListener('change', cb);
}

/** True at the desktop breakpoint (Tailwind `md`, 768 px). False on the server. */
export function useIsDesktop(): boolean {
    return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}
