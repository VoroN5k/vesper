'use client';

import { useEffect, useRef } from 'react';
import { useOnceInView } from './useOnceInView';

export type Sleep = (ms: number) => Promise<void>;

/**
 * Plays a one-off animation the first time the element scrolls into view. `play` gets a
 * sleep that stops for good once the component unmounts, so a scene never sets state on
 * an unmounted component and leaves no timers behind. With reduced motion nothing plays:
 * the caller shows the end state.
 */
export function useOnceScene<T extends Element>(threshold: number, reduced: boolean, play: (sleep: Sleep) => Promise<void>) {
    const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        const pending = timers.current;
        return () => {
            alive.current = false;
            pending.forEach(clearTimeout);
            pending.clear();
        };
    }, []);

    return useOnceInView<T>(threshold, () => {
        if (reduced) return;
        const sleep: Sleep = ms => new Promise(resolve => {
            const id = setTimeout(() => {
                timers.current.delete(id);
                if (alive.current) resolve();
            }, ms);
            timers.current.add(id);
        });
        void play(sleep);
    });
}

/** Re-runs `tick` every `ms` while mounted, unless motion is reduced. */
export function useTicker(ms: number, reduced: boolean, tick: () => void) {
    const latest = useRef(tick);
    useEffect(() => { latest.current = tick; });
    useEffect(() => {
        if (reduced) return;
        const id = setInterval(() => latest.current(), ms);
        return () => clearInterval(id);
    }, [ms, reduced]);
}
