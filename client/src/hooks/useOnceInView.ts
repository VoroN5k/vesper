'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * Calls `onEnter` once, the first time the element is at least `threshold` visible.
 * Without IntersectionObserver (old browsers, tests) it calls it right away.
 */
export function useOnceInView<T extends Element>(threshold: number, onEnter: () => void): RefObject<T | null> {
    const ref = useRef<T | null>(null);
    const latest = useRef(onEnter);
    useEffect(() => { latest.current = onEnter; });

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        if (typeof IntersectionObserver === 'undefined') {
            latest.current();
            return;
        }
        const obs = new IntersectionObserver(entries => {
            if (entries.some(e => e.isIntersecting)) {
                obs.disconnect();
                latest.current();
            }
        }, { threshold });
        obs.observe(el);
        return () => obs.disconnect();
    }, [threshold]);

    return ref;
}
