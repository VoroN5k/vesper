'use client';

import { useEffect, useState } from 'react';
import { attachmentMatches, openAttachment } from '@/src/lib/attachments';
import type { FilePayload } from '@/src/lib/v4/payload';

export type AttachmentState =
    | { status: 'loading'; url: null }
    | { status: 'ready'; url: string }
    | { status: 'error'; url: null };

/**
 * The decrypted object URL of a file payload. The sender's own fresh upload uses its
 * local blob (`localSrc`). A payload that does not belong to `fileUrl` is never fetched.
 */
export function useAttachmentUrl(
    fileUrl: string, file: FilePayload, localSrc?: string | null,
    /** false defers the download (files fetched on click, tiles once visible). */
    enabled = true,
): AttachmentState {
    const matches = attachmentMatches(fileUrl, file);
    const key = `${fileUrl}|${file.path}|${file.key}`;
    const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key, url: null, failed: false });

    useEffect(() => {
        if (localSrc || !matches || !enabled) return;
        let alive = true;
        openAttachment(fileUrl, file).then(
            (url) => { if (alive) setState({ key, url, failed: false }); },
            () => { if (alive) setState({ key, url: null, failed: true }); },
        );
        return () => { alive = false; };
    }, [key, localSrc, matches, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

    if (localSrc) return { status: 'ready', url: localSrc };
    if (!matches) return { status: 'error', url: null };
    if (state.key !== key) return { status: 'loading', url: null };
    if (state.failed) return { status: 'error', url: null };
    return state.url ? { status: 'ready', url: state.url } : { status: 'loading', url: null };
}
