'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FileText, Download, ImageOff } from 'lucide-react';
import { ImageModal } from '@/src/components/chat/ImageModal';
import { useAttachmentUrl } from '@/src/hooks/useAttachmentUrl';
import { formatFileSize } from '@/src/lib/uploadFile';
import { mediaBox, type MediaSize } from '@/src/lib/mediaBox';
import type { FilePayload } from '@/src/lib/v4/payload';

interface Props {
    /** The message's fileUrl: authorizes the download and must match `file.path`. */
    fileUrl:   string;
    /** Decrypted payload: name, MIME, size and key live only here (plan 5b). */
    file:      FilePayload;
    isMe:      boolean;
    /** The sender's own just-sent file, shown without a download. */
    localSrc?: string | null;
}

/** Same shape as the image will have, so the chat does not jump when it loads. */
function ImageSkeleton({ box }: { box: MediaSize | null }) {
    const size = box ?? { width: 220, height: 160 };
    return <div className="rounded-xl bg-slate-200 dark:bg-slate-700 animate-pulse" style={size} />;
}

export function FileBubble({ fileUrl, file, isMe, localSrc }: Readonly<Props>) {
    const t = useTranslations('message');
    const isImage = file.mime.startsWith('image/');
    // Images load when shown; other files only when the reader asks for them (up to 10 MB each).
    const [requested, setRequested] = useState(false);
    const att = useAttachmentUrl(fileUrl, file, localSrc, isImage || requested);
    const [lightbox, setLightbox] = useState(false);
    const [imgErr, setImgErr] = useState(false);
    const readyUrl = att.status === 'ready' ? att.url : null;

    // One download per click, once the file is decrypted.
    useEffect(() => {
        if (!requested || !readyUrl) return;
        const a = document.createElement('a');
        a.href = readyUrl;
        a.download = file.name;
        a.click();
        setRequested(false); // eslint-disable-line react-hooks/set-state-in-effect -- the request is consumed by this download
    }, [requested, readyUrl, file.name]);

    if (att.status === 'error' || imgErr) {
        return (
            <div className={`flex items-center gap-2 px-3 py-2 rounded-xl max-w-[260px] ${isMe ? 'bg-white/15' : 'bg-slate-100 dark:bg-slate-700'}`}>
                <ImageOff size={18} className={isMe ? 'text-indigo-200 shrink-0' : 'text-slate-400 shrink-0'} />
                <span className={`text-xs ${isMe ? 'text-indigo-100' : 'text-slate-500'}`}>{t('cannot_open')}</span>
            </div>
        );
    }

    if (isImage) {
        const box = mediaBox(file.meta);
        if (att.status === 'loading') return <ImageSkeleton box={box} />;
        return (
            <>
                <img
                    src={att.url}
                    alt={file.name}
                    onError={() => setImgErr(true)}
                    onClick={() => setLightbox(true)}
                    style={box ?? undefined}
                    className={`${box ? '' : 'max-w-[260px] max-h-[320px] min-w-[120px] min-h-[120px]'} rounded-xl object-cover cursor-pointer hover:opacity-90 block transition-opacity`}
                />
                {lightbox && (
                    <ImageModal src={att.url} alt={file.name} fileName={file.name} onClose={() => setLightbox(false)} />
                )}
            </>
        );
    }

    const body = (
        <>
            <FileText size={20} className={isMe ? 'text-indigo-200 shrink-0' : 'text-slate-400 shrink-0'} />
            <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium truncate ${isMe ? 'text-white' : 'text-slate-700 dark:text-slate-200'}`}>{file.name}</p>
                <p className={`text-xs ${isMe ? 'text-indigo-200' : 'text-slate-400'}`}>{formatFileSize(file.size)}</p>
            </div>
            <Download size={14} className={`${isMe ? 'text-indigo-200' : 'text-slate-400'} shrink-0 ${requested && att.status === 'loading' ? 'animate-pulse' : ''}`} />
        </>
    );
    const cls = `flex items-center gap-3 px-3 py-2 rounded-xl transition-colors max-w-[260px]
        ${isMe ? 'bg-white/15 hover:bg-white/25' : 'bg-slate-50 dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 border border-slate-200 dark:border-slate-600'}`;

    return (
        <button type="button" className={`${cls} text-left cursor-pointer`} aria-busy={requested || undefined}
                onClick={() => setRequested(true)}>
            {body}
        </button>
    );
}
