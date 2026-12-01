'use client';

import { useEffect, useRef } from 'react';

const KEY = '__vesperOverlay';

/**
 * Gives a full-screen overlay (the photo viewer) its own history entry on the same URL, so Back —
 * the iOS edge swipe, Android's back button — closes the overlay instead of the screen behind it.
 * When the overlay closes another way, its entry is taken back off the history.
 */
export function useBackToClose(onClose: () => void) {
    const onCloseRef = useRef(onClose);
    useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

    useEffect(() => {
        const token = crypto.randomUUID();
        let pushed = false;
        const isOurs = () => (window.history.state as Record<string, unknown> | null)?.[KEY] === token;
        const onPop = () => { if (pushed && !isOurs()) { pushed = false; onCloseRef.current(); } };

        // Deferred: React StrictMode mounts, unmounts and mounts again at once; only a mount that
        // stays should add an entry.
        const timer = setTimeout(() => {
            // Only our key: Next.js patches pushState and adds its own router state; copying its keys
            // (__NA) breaks its URL sync (see useNavState).
            window.history.pushState({ [KEY]: token }, '', window.location.href);
            pushed = true;
            window.addEventListener('popstate', onPop);
        }, 0);

        return () => {
            clearTimeout(timer);
            window.removeEventListener('popstate', onPop);
            if (pushed && isOurs()) window.history.back();
        };
    }, []);
}
