// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APPEARANCE_KEY, appearanceKey } from '@/src/lib/ui/appearance';
import { useAuthStore } from '@/src/store/useAuthStore';
import type { User } from '@/src/types/auth.types';
import { AppearanceProvider, useAppearance } from './AppearanceProvider';

const probe: { api: ReturnType<typeof useAppearance> | null } = { api: null };
function Probe() {
    const value = useAppearance();
    useEffect(() => { probe.api = value; });
    return null;
}

const html = () => document.documentElement;
const signIn = (id: number) => act(() => { useAuthStore.setState({ user: { id } as User, accessToken: 't', _hasHydrated: true }); });
const signOut = () => act(() => { useAuthStore.setState({ user: null, accessToken: null, _hasHydrated: true }); });
/** Appearance keys only: the auth store persists its own key next to them. */
const appearanceKeys = () => Object.keys(localStorage).filter(k => k.startsWith(APPEARANCE_KEY));
const mount = () => render(<AppearanceProvider><Probe /></AppearanceProvider>);

beforeEach(() => {
    localStorage.clear();
    delete html().dataset.theme;
    delete html().dataset.wallpaper;
    delete html().dataset.textSize;
    html().style.removeProperty('--msg-scale');
    useAuthStore.setState({ user: null, accessToken: null, _hasHydrated: false });
    probe.api = null;
});
afterEach(cleanup);

describe('AppearanceProvider', () => {
    it('before sign-in state is known, it keeps the boot copy', () => {
        localStorage.setItem(APPEARANCE_KEY, '{"theme":"afterglow"}');
        mount();
        expect(html().dataset.theme).toBe('afterglow');
        expect(probe.api?.appearance.theme).toBe('afterglow');
    });

    it('a signed-in account gets its own stored appearance', () => {
        localStorage.setItem(appearanceKey(1), '{"theme":"midnight","textSize":"l"}');
        mount();
        signIn(1);
        expect(html().dataset.theme).toBe('midnight');
        expect(html().style.getPropertyValue('--msg-scale')).toBe('1.12');
        expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!).theme).toBe('midnight');
    });

    it('setAppearance saves to the account and to the boot copy', () => {
        mount();
        signIn(1);
        act(() => probe.api!.setAppearance({ theme: 'midnight', textSize: 'xl' }));
        expect(html().dataset.theme).toBe('midnight');
        expect(html().dataset.textSize).toBe('xl');
        const saved = { theme: 'midnight', wallpaper: 'pattern', twinkle: true, textSize: 'xl' };
        expect(JSON.parse(localStorage.getItem(appearanceKey(1))!)).toEqual(saved);
        expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toEqual(saved);
    });

    it('two accounts on one device keep their own look', () => {
        mount();
        signIn(1);
        act(() => probe.api!.setAppearance({ theme: 'afterglow' }));
        signOut();
        expect(html().dataset.theme).toBe('dusk');
        expect(localStorage.getItem(APPEARANCE_KEY)).toBeNull();

        signIn(2);
        expect(html().dataset.theme).toBe('dusk');
        act(() => probe.api!.setAppearance({ theme: 'midnight' }));
        signOut();

        signIn(1);
        expect(html().dataset.theme).toBe('afterglow');
        signIn(2);
        expect(html().dataset.theme).toBe('midnight');
    });

    it('signed out, a change shows but is not stored', () => {
        mount();
        signOut();
        act(() => probe.api!.setAppearance({ theme: 'midnight' }));
        expect(html().dataset.theme).toBe('midnight');
        expect(appearanceKeys()).toEqual([]);
    });

    it('a corrupt account value gives defaults', () => {
        localStorage.setItem(appearanceKey(3), 'garbage');
        mount();
        signIn(3);
        expect(html().dataset.theme).toBe('dusk');
    });

    it.each([0, -1, 1.5, Number.NaN])('treats user id %s as signed out', (id) => {
        mount();
        act(() => { useAuthStore.setState({ user: { id } as User, accessToken: 't', _hasHydrated: true }); });
        act(() => probe.api!.setAppearance({ theme: 'midnight' }));
        expect(appearanceKeys()).toEqual([]);
    });
});
