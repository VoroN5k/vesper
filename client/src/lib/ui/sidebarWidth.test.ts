// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { clampSidebarWidth, loadSidebarWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from './sidebarWidth';

describe('clampSidebarWidth', () => {
    it('clamps to the allowed range', () => {
        expect(clampSidebarWidth(100)).toBe(SIDEBAR_MIN);
        expect(clampSidebarWidth(999)).toBe(SIDEBAR_MAX);
        // Telegram Web's chat column is about 360 px; 300 px crowded the settings headers.
        expect(SIDEBAR_MIN).toBe(300);
        expect(SIDEBAR_MAX).toBe(480);
    });

    it('rounds', () => {
        expect(clampSidebarWidth(333.6)).toBe(334);
    });

    it.each([['300'], [NaN], [undefined], [null], [Infinity], [{}]])('falls back to the default for %s', (v) => {
        expect(clampSidebarWidth(v)).toBe(SIDEBAR_DEFAULT);
        expect(SIDEBAR_DEFAULT).toBe(360);
    });
});

describe('loadSidebarWidth', () => {
    it('ignores the width saved under the first key (300 px default era), so everyone gets the new default', () => {
        localStorage.clear();
        localStorage.setItem('vesper-sidebar-width', '300');
        expect(loadSidebarWidth()).toBe(360);
    });
});
