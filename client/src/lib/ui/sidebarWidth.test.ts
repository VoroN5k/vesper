import { describe, expect, it } from 'vitest';
import { clampSidebarWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from './sidebarWidth';

describe('clampSidebarWidth', () => {
    it('clamps to the allowed range', () => {
        expect(clampSidebarWidth(100)).toBe(SIDEBAR_MIN);
        expect(clampSidebarWidth(999)).toBe(SIDEBAR_MAX);
        expect(SIDEBAR_MIN).toBe(260);
        expect(SIDEBAR_MAX).toBe(420);
    });

    it('rounds', () => {
        expect(clampSidebarWidth(333.6)).toBe(334);
    });

    it.each([['300'], [NaN], [undefined], [null], [Infinity], [{}]])('falls back to the default for %s', (v) => {
        expect(clampSidebarWidth(v)).toBe(SIDEBAR_DEFAULT);
        expect(SIDEBAR_DEFAULT).toBe(300);
    });
});
