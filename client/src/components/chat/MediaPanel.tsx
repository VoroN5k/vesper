'use client';

import { useState, useEffect, useRef } from 'react';
import { X, FileText, Download, Loader2, ImageOff, Image, Mic, Paperclip } from 'lucide-react';
import { ImageModal }   from './ImageModal';
import { VoiceBubble }  from './VoiceBubble';
import { formatFileSize } from '@/src/lib/uploadFile';
import { useAttachmentUrl } from '@/src/hooks/useAttachmentUrl';
import { useInView } from '@/src/hooks/useInView';
import type { FilePayload } from '@/src/lib/v4/payload';
import type { Message } from '@/src/types/conversation.types';

/** A decrypted attachment: the message plus its file payload (plan 5b: nothing about files is in clear). */
interface MediaFile {
    id:        number;
    fileUrl:   string;
    file:      FilePayload;
    createdAt: string;
    senderId:  number;
    sender:    { id: number; nickname: string };
}

type Tab = 'media' | 'voice' | 'files';

interface Props {
    conversationId: number;
    currentUserId:  number | string;
    onClose:        () => void;
    /** The conversation's attachments, already decrypted (useMessages.presentMessages). */
    loadMedia:      () => Promise<Message[]>;
}

function toMediaFile(m: Message): MediaFile | null {
    const p = m._payload;
    if (!m.id || !m.fileUrl || m.deletedAt || p?.t !== 'file') return null;
    return {
        id: Number(m.id), fileUrl: m.fileUrl, file: p, createdAt: String(m.createdAt), senderId: Number(m.senderId),
        sender: m.sender ? { id: m.sender.id, nickname: m.sender.nickname } : { id: Number(m.senderId), nickname: '' },
    };
}

function categorize(msgs: MediaFile[]) {
    const media: MediaFile[] = [], voice: MediaFile[] = [], files: MediaFile[] = [];
    for (const m of msgs) {
        if (m.file.mime.startsWith('image/')) { media.push(m); continue; }
        if (m.file.mime.startsWith('audio/') && m.file.meta?.duration !== undefined) { voice.push(m); continue; }
        files.push(m);
    }
    return { media, voice, files };
}

function formatDay(s: string): string {
    const d = new Date(s), now = new Date();
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString())   return 'Yesterday';
    return d.toLocaleDateString('en-US', { day: 'numeric', month: 'long' });
}

function groupByDay(items: MediaFile[]) {
    const groups: { label: string; items: MediaFile[] }[] = [];
    for (const m of items) {
        const label = formatDay(m.createdAt);
        const last  = groups[groups.length - 1];
        if (last?.label === label) last.items.push(m);
        else groups.push({ label, items: [m] });
    }
    return groups;
}

// Skeleton rows
function GridSkeleton() {
    return (
        <div className="p-3">
            <div className="skeleton h-3 rounded-full w-16 mb-3" />
            <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: 9 }).map((_, i) => (
                    <div key={i} className="skeleton aspect-square rounded-lg" />
                ))}
            </div>
        </div>
    );
}

function ListSkeleton() {
    return (
        <div className="py-2">
            <div className="skeleton h-3 rounded-full w-16 mx-4 mb-3" />
            {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-2.5 animate-pulse" style={{ animationDelay: `${i * 50}ms` }}>
                    <div className="skeleton w-9 h-9 rounded-xl shrink-0" />
                    <div className="flex-1 space-y-2">
                        <div className="skeleton h-2.5 rounded-full w-3/5" />
                        <div className="skeleton h-2 rounded-full w-2/5" />
                    </div>
                </div>
            ))}
        </div>
    );
}

// Image tile
function ImageTile({ m, onLightbox }: {
    m: MediaFile;
    onLightbox: (s: { src: string; name?: string }) => void;
}) {
    // Up to 200 tiles: decrypt each only when it scrolls into view.
    const boxRef = useRef<HTMLDivElement>(null);
    const visible = useInView(boxRef);
    const att = useAttachmentUrl(m.fileUrl, m.file, null, visible);
    if (!visible) return <div ref={boxRef} className="skeleton w-full h-full rounded-lg" />;
    if (att.status === 'error') return (
        <div className="w-full h-full flex items-center justify-center rounded-lg" style={{ background: 'var(--bg-surface)' }}>
            <ImageOff size={14} style={{ color: 'var(--text-3)' }} />
        </div>
    );
    if (att.status === 'loading') return <div className="skeleton w-full h-full rounded-lg" />;
    return (
        <img
            src={att.url}
            alt={m.file.name}
            className="w-full h-full object-cover rounded-lg cursor-pointer transition-opacity duration-150 hover:opacity-80"
            onClick={() => onLightbox({ src: att.url, name: m.file.name })}
        />
    );
}

// File row
function FileRow({ m }: { m: MediaFile }) {
    // Downloaded and decrypted only on click.
    const [want, setWant] = useState(false);
    const att = useAttachmentUrl(m.fileUrl, m.file, null, want);
    const readyUrl = att.status === 'ready' ? att.url : null;
    useEffect(() => {
        if (!want || !readyUrl) return;
        const a = document.createElement('a');
        a.href = readyUrl;
        a.download = m.file.name;
        a.click();
        setWant(false); // eslint-disable-line react-hooks/set-state-in-effect -- the request is consumed by this download
    }, [want, readyUrl, m.file.name]);
    return (
        <div className="flex items-center gap-3 px-4 py-2.5 transition-colors duration-100 group">
            <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: 'var(--accent-dim)', border: '1px solid var(--border-accent)' }}
            >
                <FileText size={14} style={{ color: 'var(--accent-bright)' }} />
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium truncate" style={{ color: 'var(--text-1)' }}>{m.file.name}</p>
                <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>{formatFileSize(m.file.size)} · 🔒</p>
            </div>
            {att.status === 'error' ? (
                <ImageOff size={13} style={{ color: 'var(--text-3)' }} />
            ) : want ? (
                <Loader2 size={13} className="animate-spin" style={{ color: 'var(--text-3)' }} />
            ) : (
                <button type="button" onClick={() => setWant(true)} aria-label={m.file.name}
                        className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
                        style={{ color: 'var(--text-3)' }}>
                    <Download size={13} />
                </button>
            )}
        </div>
    );
}

function Empty({ label }: { label: string }) {
    return (
        <div className="flex flex-col items-center justify-center py-16 gap-3" style={{ color: 'var(--text-3)' }}>
            <Paperclip size={28} className="opacity-40" />
            <p className="text-[12px]">{label}</p>
        </div>
    );
}

export function MediaPanel({ conversationId, currentUserId, onClose, loadMedia }: Readonly<Props>) {
    const [tab, setTab]         = useState<Tab>('media');
    const [all, setAll]         = useState<MediaFile[]>([]);
    const [loading, setLoading] = useState(true);
    const [lightbox, setLightbox] = useState<{ src: string; name?: string } | null>(null);
    const panelRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let alive = true;
        loadMedia()
            .then(list => { if (alive) setAll(list.map(toMediaFile).filter((m): m is MediaFile => m !== null)); })
            .catch(() => {})
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const h = (e: MouseEvent) => {
            if (panelRef.current && !panelRef.current.contains(e.target as Node)) onClose();
        };
        const t = setTimeout(() => document.addEventListener('mousedown', h), 80);
        return () => { clearTimeout(t); document.removeEventListener('mousedown', h); };
    }, [onClose]);

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !lightbox) onClose(); };
        document.addEventListener('keydown', h);
        return () => document.removeEventListener('keydown', h);
    }, [onClose, lightbox]);

    const { media, voice, files } = categorize(all);

    const TABS: { id: Tab; label: string; icon: React.ReactNode; count: number }[] = [
        { id: 'media', label: 'Media',  icon: <Image size={13} />,      count: media.length },
        { id: 'voice', label: 'Voice',  icon: <Mic size={13} />,        count: voice.length },
        { id: 'files', label: 'Files',  icon: <Paperclip size={13} />,  count: files.length },
    ];

    return (
        <>
            <div
                ref={panelRef}
                className="absolute top-0 right-0 h-full w-[300px] flex flex-col z-20 panel-enter"
                style={{
                    background: 'var(--bg-surface)',
                    borderLeft: '1px solid var(--border)',
                    boxShadow: '-8px 0 32px rgba(0,0,0,0.3)',
                }}
            >
                {/* Header */}
                <div
                    className="flex items-center justify-between px-4 py-4 shrink-0"
                    style={{ borderBottom: '1px solid var(--border)' }}
                >
                    <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                        Attachments
                    </h3>
                    <button
                        onClick={onClose}
                        className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-all duration-150"
                        style={{ color: 'var(--text-3)' }}
                        onMouseEnter={e => {
                            (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.05)';
                            (e.currentTarget as HTMLElement).style.color = 'var(--text-2)';
                        }}
                        onMouseLeave={e => {
                            (e.currentTarget as HTMLElement).style.background = 'transparent';
                            (e.currentTarget as HTMLElement).style.color = 'var(--text-3)';
                        }}
                    >
                        <X size={14} />
                    </button>
                </div>

                {/* Tabs */}
                <div
                    className="flex shrink-0"
                    style={{ borderBottom: '1px solid var(--border)' }}
                >
                    {TABS.map(t => (
                        <button
                            key={t.id}
                            onClick={() => setTab(t.id)}
                            className="flex-1 flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold cursor-pointer transition-all duration-150"
                            style={{
                                color: tab === t.id ? 'var(--accent-bright)' : 'var(--text-3)',
                                borderBottom: tab === t.id ? '2px solid var(--accent)' : '2px solid transparent',
                                marginBottom: '-1px',
                            }}
                        >
                            {t.icon}
                            {t.label}
                            {!loading && t.count > 0 && (
                                <span style={{ color: tab === t.id ? 'var(--accent-bright)' : 'var(--text-3)', fontSize: '9px' }}>
                  {t.count}
                </span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto chat-scroll">
                    {loading ? (
                        tab === 'media' ? <GridSkeleton /> : <ListSkeleton />
                    ) : tab === 'media' ? (
                        groupByDay(media).length === 0 ? <Empty label="No photos or videos" /> : (
                            <div className="p-3">
                                {groupByDay(media).map(g => (
                                    <div key={g.label} className="mb-4">
                                        <p className="text-[10px] font-semibold uppercase tracking-widest mb-2" style={{ color: 'var(--text-3)' }}>
                                            {g.label}
                                        </p>
                                        <div className="grid grid-cols-3 gap-1">
                                            {g.items.map(m => (
                                                <div key={m.id} className="aspect-square overflow-hidden rounded-lg" style={{ background: 'var(--bg-elevated)' }}>
                                                    <ImageTile m={m} onLightbox={setLightbox} />
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )
                    ) : tab === 'voice' ? (
                        groupByDay(voice).length === 0 ? <Empty label="No voice messages" /> : (
                            <div className="py-2">
                                {groupByDay(voice).map(g => (
                                    <div key={g.label} className="mb-4">
                                        <p className="text-[10px] font-semibold uppercase tracking-widest px-4 py-1.5" style={{ color: 'var(--text-3)' }}>
                                            {g.label}
                                        </p>
                                        {g.items.map(m => (
                                            <div key={m.id} className="px-4 py-2.5">
                                                <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--text-2)' }}>
                            {String(m.senderId) === String(currentUserId) ? 'You' : m.sender.nickname}
                          </span>
                                                    <span className="text-[10px] font-mono" style={{ color: 'var(--text-3)' }}>
                            {new Date(m.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                                                </div>
                                                <div className="rounded-xl px-2 py-1.5" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                                                    <VoiceBubble fileUrl={m.fileUrl} file={m.file} isMe={false} />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        )
                    ) : (
                        groupByDay(files).length === 0 ? <Empty label="No files" /> : (
                            <div className="py-2">
                                {groupByDay(files).map(g => (
                                    <div key={g.label} className="mb-4">
                                        <p className="text-[10px] font-semibold uppercase tracking-widest px-4 py-1.5" style={{ color: 'var(--text-3)' }}>
                                            {g.label}
                                        </p>
                                        {g.items.map(m => (
                                            <FileRow key={m.id} m={m} />
                                        ))}
                                    </div>
                                ))}
                            </div>
                        )
                    )}
                </div>
            </div>

            {lightbox && (
                <ImageModal
                    src={lightbox.src}
                    alt={lightbox.name ?? 'image'}
                    fileName={lightbox.name}
                    onClose={() => setLightbox(null)}
                />
            )}
        </>
    );
}