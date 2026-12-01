'use client';

import { useEffect } from 'react';
import { resolveOpenConversation, type ListStatus, type NavState } from '@/src/lib/ui/navState';

/**
 * The open chat of the shell: the URL's `c` looked up in the user's own list. An id the user does
 * not have is dropped from the URL (replace, no new history entry) once the whole list is loaded.
 */
export function useOpenConversation<T extends { id: number }>(
    nav: NavState, conversations: readonly T[], status: ListStatus, replace: (next: NavState) => void,
): T | null {
    const { conv, invalid } = resolveOpenConversation(nav.convId, conversations, status);
    useEffect(() => {
        if (invalid) replace({ ...nav, convId: null });
    }, [invalid, nav, replace]);
    return conv;
}
