// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { resolveSignedUrl, useSignedUrl } from './useSignedUrl';

const get = vi.hoisted(() => vi.fn(async (_url: string, opts: { params: { path: string } }) => ({
    data: { url: `https://signed.example.test/${opts.params.path}`, expiresAt: Date.now() + 3_600_000 },
})));
vi.mock('@/src/lib/axios', () => ({ default: { get } }));

describe('useSignedUrl (QA S7)', () => {
    it('signs a storage path through the server', async () => {
        const { result } = renderHook(() => useSignedUrl('/storage/b/avatars/1/a.png'));
        await waitFor(() => expect(result.current).toBe('https://signed.example.test/avatars/1/a.png'));
    });

    it('never renders an external URL (tracking pixel in an avatar)', async () => {
        get.mockClear();
        const { result } = renderHook(() => useSignedUrl('http://127.0.0.1:2527/track.gif?group=2'));
        await new Promise((r) => setTimeout(r, 20));
        expect(result.current).toBeNull();
        expect(get).not.toHaveBeenCalled();
    });

    it('refuses to resolve an external URL for a download', async () => {
        await expect(resolveSignedUrl('https://tracker.example/x')).rejects.toThrow();
    });
});
