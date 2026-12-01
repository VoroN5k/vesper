import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilePayload } from './v4/payload';

vi.mock('@/src/hooks/useSignedUrl', () => ({
    resolveSignedUrl: vi.fn(async (fileUrl: string) => `https://signed.example.test${fileUrl}`),
    extractStoragePath: (u: string | null | undefined) => {
        const m = u?.match(/^\/storage\/[^/]+\/(.+)$/);
        return m ? m[1] : null;
    },
}));

const { attachmentMatches, encryptAttachment, openAttachment, releaseAttachment, ATTACHMENT_CACHE_MAX } = await import('./attachments');

const fileUrl = '/storage/bucket/7/blob-1';
const filePayload = (key: string, path = '7/blob-1'): FilePayload => ({
    v: 1, t: 'file', path, name: 'a.txt', mime: 'text/plain', size: 5, key,
});

describe('attachments', () => {
    let stored: Uint8Array;
    const fetchMock = vi.fn(async () => new Response(stored.slice() as Uint8Array<ArrayBuffer>));

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockClear();
    });
    afterEach(() => vi.unstubAllGlobals());

    it('encrypt → open round-trips bytes and mime', async () => {
        const { blob, key } = await encryptAttachment(new Blob(['hello']));
        stored = new Uint8Array(await blob.arrayBuffer());
        expect(blob.type).toBe('application/octet-stream');
        const p = filePayload(key);
        const url = await openAttachment(fileUrl, p);
        expect(url.startsWith('blob:')).toBe(true);
        expect(fetchMock).toHaveBeenCalledWith(`https://signed.example.test${fileUrl}`);
        releaseAttachment(p);
    });

    it('openAttachment decrypts to the payload mime', async () => {
        const created: Blob[] = [];
        const spy = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { created.push(b as Blob); return 'blob:x'; });
        const { blob, key } = await encryptAttachment(new Blob(['hello']));
        stored = new Uint8Array(await blob.arrayBuffer());
        const p = filePayload(key);
        await openAttachment(fileUrl, p);
        expect(created[0].type).toBe('text/plain');
        expect(await created[0].text()).toBe('hello');
        releaseAttachment(p);
        spy.mockRestore();
    });

    it('openAttachment rejects tampered ciphertext', async () => {
        const { blob, key } = await encryptAttachment(new Blob(['hello']));
        stored = new Uint8Array(await blob.arrayBuffer());
        stored[3] ^= 1;
        const spy = vi.spyOn(URL, 'createObjectURL');
        await expect(openAttachment(fileUrl, filePayload(key))).rejects.toThrow();
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    it('openAttachment shares one fetch for concurrent calls', async () => {
        const { blob, key } = await encryptAttachment(new Blob(['hello']));
        stored = new Uint8Array(await blob.arrayBuffer());
        const p = filePayload(key);
        const [a, b] = await Promise.all([openAttachment(fileUrl, p), openAttachment(fileUrl, p)]);
        expect(a).toBe(b);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        releaseAttachment(p);
    });

    it('a failed open is not cached', async () => {
        const { blob, key } = await encryptAttachment(new Blob(['hello']));
        stored = new Uint8Array(4);
        const p = filePayload(key);
        await expect(openAttachment(fileUrl, p)).rejects.toThrow();
        stored = new Uint8Array(await blob.arrayBuffer());
        await expect(openAttachment(fileUrl, p)).resolves.toMatch(/^blob:/);
        releaseAttachment(p);
    });

    it('attachmentMatches truth table', () => {
        const key = btoa(String.fromCharCode(...new Uint8Array(44)));
        expect(attachmentMatches(fileUrl, filePayload(key))).toBe(true);
        expect(attachmentMatches('/storage/bucket/7/other', filePayload(key))).toBe(false);
        expect(attachmentMatches(null, filePayload(key))).toBe(false);
        expect(attachmentMatches(fileUrl, { v: 1, t: 'sticker', id: 'ckx1a2b3c4d5e6f7g8h9i0j1' })).toBe(false);
        expect(attachmentMatches(null, { v: 1, t: 'gif', id: 'abc' })).toBe(true);
        expect(attachmentMatches(undefined, { v: 1, t: 'text', body: 'x' })).toBe(true);
    });

    it('evicts and revokes the oldest decrypted files beyond the cache limit', async () => {
        const revoked: string[] = [];
        let n = 0;
        const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++n}`);
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => { revoked.push(u); });
        const { blob, key } = await encryptAttachment(new Blob(['hello']));
        stored = new Uint8Array(await blob.arrayBuffer());
        const payloads = Array.from({ length: ATTACHMENT_CACHE_MAX + 1 }, (_, i) => filePayload(key, `7/evict-${i}`));
        for (const p of payloads) await openAttachment(`/storage/bucket/${p.path}`, p);
        expect(revoked).toEqual(['blob:1']);
        for (const p of payloads) releaseAttachment(p);
        create.mockRestore(); revoke.mockRestore();
    });
});
