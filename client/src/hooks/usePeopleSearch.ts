'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import api from '@/src/lib/axios';
import type { UserSearchResult } from '@/src/types/conversation.types';

const MIN_CHARS = 2;
const DEBOUNCE_MS = 350;

/** People search (`/friends/search`) with debounce; stale responses are dropped. */
export function usePeopleSearch() {
    const [query, setQueryState] = useState('');
    const [results, setResults] = useState<UserSearchResult[]>([]);
    const [loading, setLoading] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const seq = useRef(0);

    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

    const setQuery = useCallback((q: string) => {
        setQueryState(q);
        if (timer.current) clearTimeout(timer.current);
        const trimmed = q.trim();
        const mine = ++seq.current;
        if (trimmed.length < MIN_CHARS) { setResults([]); setLoading(false); return; }
        setLoading(true);
        timer.current = setTimeout(async () => {
            try {
                const res = await api.get<UserSearchResult[]>('/friends/search', { params: { q: trimmed } });
                if (mine === seq.current) setResults(res.data);
            } catch {
                if (mine === seq.current) setResults([]);
            } finally {
                if (mine === seq.current) setLoading(false);
            }
        }, DEBOUNCE_MS);
    }, []);

    /** Optimistic update after sending a request. */
    const patchResult = useCallback((id: number, patch: Partial<UserSearchResult>) => {
        setResults(prev => prev.map(u => (u.id === id ? { ...u, ...patch } : u)));
    }, []);

    return { query, setQuery, results, loading, active: query.trim().length >= MIN_CHARS, patchResult };
}
