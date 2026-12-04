'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import s from './landing.module.css';

/**
 * Fades its content in when it scrolls into view. The hidden state is added only after
 * hydration, so without JavaScript (or IntersectionObserver) everything stays visible.
 */
export function Reveal({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        el.classList.add(s.rv);
        const obs = new IntersectionObserver(entries => {
            if (entries.some(e => e.isIntersecting)) {
                el.classList.add(s.in);
                obs.disconnect();
            }
        }, { threshold: 0.15 });
        obs.observe(el);
        return () => obs.disconnect();
    }, []);
    return <div ref={ref} id={id} className={className}>{children}</div>;
}
