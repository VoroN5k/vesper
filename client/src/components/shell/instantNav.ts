'use client';

import { createContext, useContext } from 'react';

/**
 * True when the current screen change was a Back/Forward the browser already animated itself
 * (iOS edge swipe, Android back gesture): screens then change without their own transition,
 * otherwise the user sees the same move twice. Set by AppShell from useNavState().instant.
 */
export const InstantNavContext = createContext(false);

export const useInstantNav = (): boolean => useContext(InstantNavContext);
