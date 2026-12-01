import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * False during server rendering and hydration, true once running in the browser.
 * Replaces the `useEffect(() => setMounted(true), [])` pattern for portals
 * without an extra render pass.
 */
export function useIsClient(): boolean {
    return useSyncExternalStore(subscribe, () => true, () => false);
}
