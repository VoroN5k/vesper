'use client';

import { useEffect, useState } from 'react';

// The sparkle trail of "Вечірня зоря" (spec §5.5): a few ✦ fade out to the left of the bubble,
// along the arc it rose in on, then a small star glints at the bubble corner. Decorative, never
// blocks input. Sparkles stay within the bubble's height: anything below the last bubble would
// enlarge the chat's scroll area and make the message jump when it is removed.

const SPARKS = [
    { x: -14, y: 10, d: 0 },
    { x: -30, y: 35, d: 60 },
    { x: -12, y: 55, d: 110 },
    { x: -42, y: 70, d: 160 },
    { x: -24, y: 80, d: 210 },
];

export function EveningStar() {
    const [done, setDone] = useState(false);
    useEffect(() => {
        const t = setTimeout(() => setDone(true), 1100);
        return () => clearTimeout(t);
    }, []);
    if (done) return null;
    return (
        <span data-evening-star aria-hidden="true" className="evening-star pointer-events-none absolute inset-0">
            {SPARKS.map((s, i) => (
                <span key={i} className="evening-spark absolute text-[11px]"
                      style={{ left: `${s.x}px`, top: `${s.y}%`, animationDelay: `${s.d}ms` }}>✦</span>
            ))}
            <span className="evening-glint absolute -top-1.5 -right-1.5 text-[14px]">✦</span>
        </span>
    );
}
