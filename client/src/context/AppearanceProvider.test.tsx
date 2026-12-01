// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APPEARANCE_KEY } from '@/src/lib/ui/appearance';
import { AppearanceProvider, useAppearance } from './AppearanceProvider';

const probe: { api: ReturnType<typeof useAppearance> | null } = { api: null };
function Probe() {
    const value = useAppearance();
    useEffect(() => { probe.api = value; });
    return null;
}

beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.wallpaper;
    probe.api = null;
});
afterEach(cleanup);

describe('AppearanceProvider', () => {
    it('applies the stored appearance to <html>', () => {
        localStorage.setItem(APPEARANCE_KEY, '{"theme":"afterglow"}');
        render(<AppearanceProvider><Probe /></AppearanceProvider>);
        expect(document.documentElement.dataset.theme).toBe('afterglow');
        expect(document.documentElement.dataset.wallpaper).toBe('pattern');
        expect(probe.api?.appearance.theme).toBe('afterglow');
    });

    it('setAppearance updates <html> and persists', () => {
        render(<AppearanceProvider><Probe /></AppearanceProvider>);
        act(() => probe.api!.setAppearance({ theme: 'midnight' }));
        expect(document.documentElement.dataset.theme).toBe('midnight');
        expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toEqual({
            theme: 'midnight', wallpaper: 'pattern', twinkle: true,
        });
    });

    it('survives corrupt storage', () => {
        localStorage.setItem(APPEARANCE_KEY, 'garbage');
        render(<AppearanceProvider><Probe /></AppearanceProvider>);
        expect(document.documentElement.dataset.theme).toBe('dusk');
    });
});
