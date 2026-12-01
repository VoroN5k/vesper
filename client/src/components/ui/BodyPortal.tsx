'use client';

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useIsClient } from '@/src/hooks/useIsClient';

/**
 * Renders a modal in <body>. `position: fixed` is relative to the nearest transformed ancestor,
 * and screens move with transforms, so a modal left inside a panel would cover only that panel.
 */
export function BodyPortal({ children }: { children: ReactNode }) {
    const isClient = useIsClient();
    return isClient ? createPortal(children, document.body) : null;
}
