'use client';

import { useState, useEffect, useCallback } from 'react';
import api from '@/src/lib/axios';
import { StickerPack } from '@/src/types/sticker.types';

export function useStickers() {
    const [packs,   setPacks]   = useState<StickerPack[]>([]);
    const [loading, setLoading] = useState(false);
    const [fetched, setFetched] = useState(false);

    const fetchPacks = useCallback(async () => {
        if (fetched) return;
        setLoading(true);
        try {
            const { data } = await api.get<StickerPack[]>('/stickers/packs');
            setPacks(data);
            setFetched(true);
        } catch {
        } finally {
            setLoading(false);
        }
    }, [fetched]);

    const installPack = useCallback(async (packId: string) => {
        await api.post(`/stickers/packs/${packId}/install`);
    }, []);

    const uninstallPack = useCallback(async (packId: string) => {
        await api.delete(`/stickers/packs/${packId}/install`);
        setPacks(prev => prev.filter(p => p.isBuiltIn || p.id !== packId));
    }, []);

    return { packs, loading, fetchPacks, installPack, uninstallPack };
}

export function useDiscoverPacks() {
    const [packs,   setPacks]   = useState<StickerPack[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        api.get<StickerPack[]>('/stickers/packs/discover')
            .then(r => setPacks(r.data))
            .catch(() => {})
            .finally(() => setLoading(false));
    }, []);

    const install = useCallback(async (packId: string) => {
        await api.post(`/stickers/packs/${packId}/install`);
        setPacks(prev => prev.map(p => p.id === packId ? { ...p, isInstalled: true } : p));
    }, []);

    const uninstall = useCallback(async (packId: string) => {
        await api.delete(`/stickers/packs/${packId}/install`);
        setPacks(prev => prev.map(p => p.id === packId ? { ...p, isInstalled: false } : p));
    }, []);

    return { packs, loading, install, uninstall };
}
