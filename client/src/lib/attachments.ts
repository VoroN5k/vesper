// Encrypted attachments (plan 5b design §4.3, §7). Every file, image and voice message is
// AES-256-GCM encrypted on this device with a fresh key; storage only ever holds an opaque
// octet-stream blob. The key, real name and MIME type travel inside the message payload.
// Hostile input: the server may swap the blob or the message's fileUrl; AES-GCM and
// attachmentMatches reject both, and nothing undecrypted ever becomes an object URL.
import { resolveSignedUrl, extractStoragePath } from '@/src/hooks/useSignedUrl';
import { decryptMedia, encryptMedia, packMediaKey, unpackMediaKey } from './mediaEncryption';
import { uploadFile } from './uploadFile';
import { b64, unb64 } from './v4/encoding';
import type { FilePayload, V4Payload } from './v4/payload';

export async function encryptAttachment(data: Blob): Promise<{ blob: Blob; key: string }> {
    const { encryptedBlob, key, iv } = await encryptMedia(data);
    const packed = packMediaKey(key, iv);
    const out = b64(packed);
    key.fill(0); packed.fill(0);
    return { blob: encryptedBlob, key: out };
}

/** Uploads an encrypted blob; `path` is what goes into the payload, `fileUrl` onto the message. */
export async function uploadAttachment(
    blob: Blob, onProgress: (pct: number) => void, signal?: AbortSignal,
): Promise<{ fileUrl: string; path: string }> {
    const { url } = await uploadFile(new File([blob], 'blob', { type: 'application/octet-stream' }), onProgress, signal);
    const path = extractStoragePath(url);
    if (!path) throw new Error('Upload failed');
    return { fileUrl: url, path };
}

/** A file payload belongs to a message only together with that message's fileUrl, and vice versa. */
export function attachmentMatches(fileUrl: string | null | undefined, p: V4Payload): boolean {
    if (p.t !== 'file') return !fileUrl;
    return !!fileUrl && extractStoragePath(fileUrl) === p.path;
}

/** Decrypted files kept as object URLs at most (least recently used ones are revoked). */
export const ATTACHMENT_CACHE_MAX = 40;
// Insertion order = recency: a hit moves the entry to the end.
const cache = new Map<string, Promise<string>>();

function revokeWhenReady(pending: Promise<string>) {
    pending.then((url) => URL.revokeObjectURL(url), () => {});
}
const cacheKey = (p: FilePayload) => `${p.path}:${p.key}`;

async function fetchAndDecrypt(fileUrl: string, p: FilePayload): Promise<string> {
    const packed = unb64(p.key);
    if (!packed || packed.length !== 44) throw new Error('bad media key');
    const { key, iv } = unpackMediaKey(packed);
    try {
        const res = await fetch(await resolveSignedUrl(fileUrl));
        if (!res.ok) throw new Error(`download failed: ${res.status}`);
        const plain = await decryptMedia(await res.arrayBuffer(), key, iv);
        return URL.createObjectURL(new Blob([plain], { type: p.mime }));
    } finally {
        key.fill(0); packed.fill(0);
    }
}

/** Object URL of the decrypted file; concurrent callers share one download. Rejects on any failure. */
export function openAttachment(fileUrl: string, p: FilePayload): Promise<string> {
    const k = cacheKey(p);
    const hit = cache.get(k);
    if (hit) {
        cache.delete(k);
        cache.set(k, hit);
        return hit;
    }
    const pending = fetchAndDecrypt(fileUrl, p);
    cache.set(k, pending);
    pending.catch(() => { if (cache.get(k) === pending) cache.delete(k); });
    while (cache.size > ATTACHMENT_CACHE_MAX) {
        const [oldest, old] = cache.entries().next().value as [string, Promise<string>];
        cache.delete(oldest);
        revokeWhenReady(old);
    }
    return pending;
}

/** Forgets the decrypted file (self-destruct, chat cleared). */
export function releaseAttachment(p: FilePayload): void {
    const k = cacheKey(p);
    const pending = cache.get(k);
    cache.delete(k);
    if (pending) revokeWhenReady(pending);
}
