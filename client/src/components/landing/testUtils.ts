import { vi } from 'vitest';

/** jsdom has no matchMedia; answer `reduce` for the reduced-motion query. */
export function mockMatchMedia(reduce: boolean) {
    Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: vi.fn((query: string) => ({
            matches: query.includes('prefers-reduced-motion') ? reduce : false,
            media: query,
            onchange: null,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            addListener: vi.fn(),
            removeListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    });
}
