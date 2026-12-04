'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
    APPEARANCE_KEY, DEFAULT_APPEARANCE, TEXT_SCALE, THEME_BG, appearanceKey, isAccountId, parseAppearance,
    type Appearance,
} from '@/src/lib/ui/appearance';
import { useAuthStore } from '@/src/store/useAuthStore';

interface AppearanceContextValue {
    appearance: Appearance;
    setAppearance: (patch: Partial<Appearance>) => void;
}

const AppearanceContext = createContext<AppearanceContextValue>({
    appearance: { ...DEFAULT_APPEARANCE },
    setAppearance: () => {},
});

/** Whose appearance is shown: an account id, null when signed out, undefined before the auth store loads. */
type Owner = number | null | undefined;

function read(key: string): Appearance {
    if (typeof window === 'undefined') return { ...DEFAULT_APPEARANCE };
    try {
        return parseAppearance(window.localStorage.getItem(key));
    } catch {
        return { ...DEFAULT_APPEARANCE };
    }
}

function write(key: string, value: Appearance | null) {
    try {
        if (value) window.localStorage.setItem(key, JSON.stringify(value));
        else window.localStorage.removeItem(key);
    } catch { /* storage full or blocked */ }
}

function appearanceFor(owner: Owner, current: Appearance): Appearance {
    if (owner === undefined) return current;
    if (owner === null) return { ...DEFAULT_APPEARANCE };
    return read(appearanceKey(owner));
}

function applyToDocument(a: Appearance) {
    const html = document.documentElement;
    html.dataset.theme = a.theme;
    html.dataset.wallpaper = a.wallpaper;
    html.dataset.twinkle = a.twinkle ? 'on' : 'off';
    html.dataset.textSize = a.textSize;
    html.style.setProperty('--msg-scale', String(TEXT_SCALE[a.textSize]));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_BG[a.theme]);
}

/**
 * Appearance of the signed-in account (design: per account, as two accounts on one device
 * keep their own look). Signed out, the defaults show and nothing is stored.
 */
export function AppearanceProvider({ children }: { children: ReactNode }) {
    const userId = useAuthStore(s => s.user?.id);
    const hydrated = useAuthStore(s => s._hasHydrated);
    const owner: Owner = !hydrated ? undefined : isAccountId(userId) ? userId : null;

    const [state, setState] = useState<{ owner: Owner; appearance: Appearance }>(
        () => ({ owner: undefined, appearance: read(APPEARANCE_KEY) }),
    );
    // A different account (or sign-out): switch to its appearance during render, so the old
    // account's look is never painted for the new one.
    if (state.owner !== owner) {
        setState({ owner, appearance: appearanceFor(owner, state.appearance) });
    }

    useEffect(() => {
        applyToDocument(state.appearance);
        // Keep the boot copy in step: the signed-in account's look, nothing when signed out.
        if (state.owner === null) write(APPEARANCE_KEY, null);
        else if (state.owner !== undefined) write(APPEARANCE_KEY, state.appearance);
    }, [state]);

    const setAppearance = useCallback((patch: Partial<Appearance>) => {
        setState(prev => {
            const next = parseAppearance(JSON.stringify({ ...prev.appearance, ...patch }));
            if (isAccountId(prev.owner)) write(appearanceKey(prev.owner), next);
            return { owner: prev.owner, appearance: next };
        });
    }, []);

    const value = useMemo(() => ({ appearance: state.appearance, setAppearance }), [state.appearance, setAppearance]);
    return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export const useAppearance = () => useContext(AppearanceContext);
