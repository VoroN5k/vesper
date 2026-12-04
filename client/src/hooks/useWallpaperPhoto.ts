'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { isAccountId } from '@/src/lib/ui/appearance';
import { encodePhoto } from '@/src/lib/ui/photoEncode';
import { checkPhoto, deletePhoto, loadPhoto, savePhoto } from '@/src/lib/ui/wallpaperPhoto';
import { useAuthStore } from '@/src/store/useAuthStore';

export type SetPhotoResult = 'ok' | 'type' | 'size' | 'decode';

interface Snapshot { owner: number | null; url: string | null; ready: boolean }

// One blob: URL for the whole page (preview, chat wallpaper, settings tile share it).
let snap: Snapshot = { owner: null, url: null, ready: false };
let generation = 0;
const listeners = new Set<() => void>();

function publish(next: Snapshot) {
    if (snap.url && snap.url !== next.url) URL.revokeObjectURL(snap.url);
    snap = next;
    listeners.forEach(l => l());
}

function show(owner: number | null, blob: Blob | null, gen: number) {
    if (gen !== generation) return; // a newer change won
    publish({ owner, url: blob ? URL.createObjectURL(blob) : null, ready: true });
}

async function switchTo(owner: number | null) {
    const gen = ++generation;
    publish({ owner, url: null, ready: owner === null });
    if (owner === null) return;
    const blob = await loadPhoto(owner).catch(() => null);
    show(owner, blob, gen);
}

/** Test hook: forget the shared state between tests. */
export function resetWallpaperPhotoForTests() {
    generation++;
    snap = { owner: null, url: null, ready: false };
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getSnapshot = () => snap;
const SERVER: Snapshot = { owner: null, url: null, ready: false };

/** The signed-in account's wallpaper photo as a blob: URL, and ways to change it. */
export function useWallpaperPhoto() {
    const userId = useAuthStore(s => s.user?.id);
    const owner = isAccountId(userId) ? userId : null;
    const current = useSyncExternalStore(subscribe, getSnapshot, () => SERVER);

    useEffect(() => {
        if (snap.owner !== owner || (!snap.ready && generation === 0)) void switchTo(owner);
    }, [owner]);

    const setPhoto = useCallback(async (file: File): Promise<SetPhotoResult> => {
        const check = checkPhoto(file);
        if (check !== 'ok') return check;
        if (owner === null) return 'decode';
        const gen = ++generation;
        let blob: Blob;
        try {
            blob = await encodePhoto(file);
        } catch {
            return 'decode';
        }
        if (gen !== generation) return 'ok'; // a newer photo was chosen meanwhile: it wins, in storage too
        await savePhoto(owner, blob);
        show(owner, blob, gen);
        return 'ok';
    }, [owner]);

    const removePhoto = useCallback(async () => {
        if (owner === null) return;
        ++generation;
        await deletePhoto(owner);
        publish({ owner, url: null, ready: true });
    }, [owner]);

    const visible = current.owner === owner ? current : { owner, url: null, ready: false };
    return { url: visible.url, ready: visible.ready, setPhoto, removePhoto };
}
