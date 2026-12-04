// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/src/store/useAuthStore';
import type { User } from '@/src/types/auth.types';

const db = vi.hoisted(() => new Map<string, unknown>());
const encode = vi.hoisted(() => ({ fail: false }));
vi.mock('@/src/lib/ui/photoDb', () => ({
    idbGet: async (key: string) => db.get(key),
    idbPut: async (key: string, value: unknown) => { db.set(key, value); },
    idbDelete: async (key: string) => { db.delete(key); },
}));
vi.mock('@/src/lib/ui/photoEncode', () => ({
    encodePhoto: async (file: File) => {
        if (encode.fail) throw new Error('decode');
        // The first photo of a parallel pair decodes slower, so it finishes last.
        if (file.name === 'slow.jpg') await new Promise(r => setTimeout(r, 30));
        return new Blob([file.name], { type: 'image/jpeg' });
    },
}));

import { resetWallpaperPhotoForTests, useWallpaperPhoto } from './useWallpaperPhoto';

let n = 0;
const created: string[] = [];
const revoked: string[] = [];
beforeEach(() => {
    db.clear();
    encode.fail = false;
    created.length = 0;
    revoked.length = 0;
    resetWallpaperPhotoForTests();
    URL.createObjectURL = vi.fn(() => { const u = `blob:test/${++n}`; created.push(u); return u; });
    URL.revokeObjectURL = vi.fn((u: string) => { revoked.push(u); });
    useAuthStore.setState({ user: { id: 1 } as User, accessToken: 't', _hasHydrated: true });
});
afterEach(cleanup);

const jpg = (name = 'p.jpg') => new File([new Uint8Array(100)], name, { type: 'image/jpeg' });

describe('useWallpaperPhoto', () => {
    it('a decode failure says so and stores nothing', async () => {
        encode.fail = true;
        const { result } = renderHook(() => useWallpaperPhoto());
        await waitFor(() => expect(result.current.ready).toBe(true));
        let outcome = '';
        await act(async () => { outcome = await result.current.setPhoto(jpg()); });
        expect(outcome).toBe('decode');
        expect(db.size).toBe(0);
        expect(result.current.url).toBeNull();
    });

    it('a wrong type is refused before decoding', async () => {
        const { result } = renderHook(() => useWallpaperPhoto());
        let outcome = '';
        await act(async () => { outcome = await result.current.setPhoto(new File(['<svg/>'], 'x.jpg', { type: 'image/svg+xml' })); });
        expect(outcome).toBe('type');
        expect(db.size).toBe(0);
    });

    it('a second photo replaces the first and frees its URL', async () => {
        const { result } = renderHook(() => useWallpaperPhoto());
        await act(async () => { await result.current.setPhoto(jpg('one.jpg')); });
        const first = result.current.url;
        await act(async () => { await result.current.setPhoto(jpg('two.jpg')); });
        expect(result.current.url).not.toBe(first);
        expect(revoked).toContain(first);
    });

    it('when two photos are chosen at once, the newer wins on screen and in storage', async () => {
        const { result } = renderHook(() => useWallpaperPhoto());
        await act(async () => {
            await Promise.all([result.current.setPhoto(jpg('slow.jpg')), result.current.setPhoto(jpg('fast.jpg'))]);
        });
        expect(await (db.get('photo:u1') as Blob).text()).toBe('fast.jpg');
        expect(created).toHaveLength(1);
        expect(result.current.url).toBe(created[0]);
    });

    it('another account does not see the photo, and signed out there is none', async () => {
        const { result } = renderHook(() => useWallpaperPhoto());
        await act(async () => { await result.current.setPhoto(jpg()); });
        expect(result.current.url).not.toBeNull();

        act(() => { useAuthStore.setState({ user: { id: 2 } as User }); });
        await waitFor(() => expect(result.current.ready).toBe(true));
        expect(result.current.url).toBeNull();

        act(() => { useAuthStore.setState({ user: null }); });
        await waitFor(() => expect(result.current.ready).toBe(true));
        expect(result.current.url).toBeNull();

        act(() => { useAuthStore.setState({ user: { id: 1 } as User }); });
        await waitFor(() => expect(result.current.url).not.toBeNull());
    });

    it('removePhoto deletes it and frees the URL', async () => {
        const { result } = renderHook(() => useWallpaperPhoto());
        await act(async () => { await result.current.setPhoto(jpg()); });
        const url = result.current.url!;
        await act(async () => { await result.current.removePhoto(); });
        expect(result.current.url).toBeNull();
        expect(db.size).toBe(0);
        expect(revoked).toContain(url);
    });
});
