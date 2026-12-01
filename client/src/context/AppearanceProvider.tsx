'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
    APPEARANCE_KEY, DEFAULT_APPEARANCE, THEME_BG, parseAppearance, type Appearance,
} from '@/src/lib/ui/appearance';

interface AppearanceContextValue {
    appearance: Appearance;
    setAppearance: (patch: Partial<Appearance>) => void;
}

const AppearanceContext = createContext<AppearanceContextValue>({
    appearance: { ...DEFAULT_APPEARANCE },
    setAppearance: () => {},
});

function readStored(): Appearance {
    if (typeof window === 'undefined') return { ...DEFAULT_APPEARANCE };
    try {
        return parseAppearance(window.localStorage.getItem(APPEARANCE_KEY));
    } catch {
        return { ...DEFAULT_APPEARANCE };
    }
}

function applyToDocument(a: Appearance) {
    const html = document.documentElement;
    html.dataset.theme = a.theme;
    html.dataset.wallpaper = a.wallpaper;
    html.dataset.twinkle = a.twinkle ? 'on' : 'off';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_BG[a.theme]);
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
    const [appearance, setState] = useState<Appearance>(readStored);

    useEffect(() => { applyToDocument(appearance); }, [appearance]);

    const setAppearance = useCallback((patch: Partial<Appearance>) => {
        setState(prev => {
            const next = parseAppearance(JSON.stringify({ ...prev, ...patch }));
            try { window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
            return next;
        });
    }, []);

    const value = useMemo(() => ({ appearance, setAppearance }), [appearance, setAppearance]);
    return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export const useAppearance = () => useContext(AppearanceContext);
