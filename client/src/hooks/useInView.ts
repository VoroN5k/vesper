'use client';

import { useEffect, useState, type RefObject } from 'react';

/** True once the element has scrolled into view (stays true). Without IntersectionObserver: true. */
export function useInView(ref: RefObject<Element | null>): boolean {
    const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
    useEffect(() => {
        const el = ref.current;
        if (seen || !el || typeof IntersectionObserver === 'undefined') return;
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
        }, { rootMargin: '200px' });
        io.observe(el);
        return () => io.disconnect();
    }, [ref, seen]);
    return seen;
}
