'use client';

import { useEffect, useState } from 'react';
import api from '@/src/lib/axios';

// Sticker images by id (plan 5b): GET /stickers/:id, cached for the session.
const cache = new Map<string, Promise<string | null>>();

function lookup(id: string): Promise<string | null> {
    let hit = cache.get(id);
    if (!hit) {
        hit = api.get<{ id: string; url: string }>(`/stickers/${encodeURIComponent(id)}`)
            .then((r) => (typeof r.data?.url === 'string' && /^https:\/\//.test(r.data.url) ? r.data.url : null))
            .catch(() => { cache.delete(id); return null; });
        cache.set(id, hit);
    }
    return hit;
}

export function useSticker(id: string): { url: string | null; failed: boolean } {
    const [state, setState] = useState<{ id: string; url: string | null; done: boolean }>({ id, url: null, done: false });
    useEffect(() => {
        let alive = true;
        lookup(id).then((url) => { if (alive) setState({ id, url, done: true }); });
        return () => { alive = false; };
    }, [id]);
    if (state.id !== id || !state.done) return { url: null, failed: false };
    return { url: state.url, failed: state.url === null };
}
