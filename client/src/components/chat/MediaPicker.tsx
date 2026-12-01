'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X, Loader2 } from 'lucide-react';
import { StickerPicker }   from './StickerPicker';
import { useStickers }     from '@/src/hooks/useStickers';
import { Sticker, StickerPack } from '@/src/types/sticker.types';

type Tab = 'gif' | 'sticker';

// ── Giphy ─────────────────────────────────────────────────────────────────────

interface GifResult {
    id: string; url: string; preview: string; w: number; h: number; title: string;
}

/** The subset of a Giphy API item that we read. */
interface GiphyImage { url?: string; width?: string; height?: string }
interface GiphyItem {
    id: string;
    title?: string;
    images?: { original?: GiphyImage; downsized?: GiphyImage; fixed_width?: GiphyImage };
}

const GIF_API_KEY = process.env.NEXT_PUBLIC_GIPHY_API_KEY ?? '';
const LIMIT = 24;

async function fetchGifs(query: string, offset = 0): Promise<{ results: GifResult[]; nextOffset: number }> {
    const base = query.trim()
        ? `https://api.giphy.com/v1/gifs/search?q=${encodeURIComponent(query.trim())}`
        : `https://api.giphy.com/v1/gifs/trending?`;
    const url = `${base}&api_key=${GIF_API_KEY}&limit=${LIMIT}&offset=${offset}&rating=g&bundle=messaging_non_clips`;
    const res  = await fetch(url);
    const data: { data?: GiphyItem[] } = await res.json();
    const results: GifResult[] = (data.data ?? []).map((r) => ({
        id:      r.id,
        url:     r.images?.original?.url    ?? r.images?.downsized?.url ?? '',
        preview: r.images?.fixed_width?.url ?? r.images?.original?.url  ?? '',
        w:       Number(r.images?.fixed_width?.width)  || 200,
        h:       Number(r.images?.fixed_width?.height) || 150,
        title:   r.title ?? '',
    })).filter((r: GifResult) => r.url);
    return { results, nextOffset: offset + results.length };
}

// ── GIF tab ───────────────────────────────────────────────────────────────────

/** `onSelect` gets the Giphy id: a sent GIF carries only the id (payload.ts GIF_URL). */
function GifTab({ onSelect }: { onSelect: (id: string) => void }) {
    const [query,   setQuery]   = useState('');
    const [gifs,    setGifs]    = useState<GifResult[]>([]);
    const [loading, setLoading] = useState(true);
    const [offset,  setOffset]  = useState(0);
    const [hasMore, setHasMore] = useState(true);

    const searchRef   = useRef<HTMLInputElement>(null);
    const scrollRef   = useRef<HTMLDivElement>(null);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const loadingMore = useRef(false);

    const load = useCallback(async (q: string, replace = true) => {
        if (!GIF_API_KEY) return;
        setLoading(replace);
        try {
            const cur = replace ? 0 : offset;
            const { results, nextOffset } = await fetchGifs(q, cur);
            setGifs(prev => replace ? results : [...prev, ...results]);
            setOffset(nextOffset);
            setHasMore(results.length === LIMIT);
        } catch {}
        finally { setLoading(false); loadingMore.current = false; }
    }, [offset]);

    useEffect(() => {
        load('', true);
        setTimeout(() => searchRef.current?.focus(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => load(query, true), 350);
        return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query]);

    const onScroll = useCallback(() => {
        const el = scrollRef.current;
        if (!el || loadingMore.current || !hasMore || loading) return;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
            loadingMore.current = true;
            load(query, false);
        }
    }, [hasMore, loading, load, query]);

    const col0 = gifs.filter((_, i) => i % 2 === 0);
    const col1 = gifs.filter((_, i) => i % 2 !== 0);
    const noKey = !GIF_API_KEY;

    return (
        <div className="flex flex-col h-full">
            <div className="px-3 pt-2 pb-1.5 shrink-0">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl"
                    style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border)' }}>
                    <Search size={12} style={{ color: 'var(--text-3)' }} className="shrink-0" />
                    <input
                        ref={searchRef}
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="Search GIFs…"
                        className="flex-1 bg-transparent outline-none text-[13px] min-w-0"
                        style={{ color: 'var(--text-1)', caretColor: 'var(--accent)' }}
                    />
                    {query && (
                        <button onClick={() => setQuery('')} style={{ color: 'var(--text-3)' }}
                            className="transition-colors hover:opacity-70 cursor-pointer">
                            <X size={11} />
                        </button>
                    )}
                </div>
            </div>
            <div className="px-3 pb-1 shrink-0">
                <span className="text-[9px] uppercase tracking-wider font-semibold"
                    style={{ color: 'var(--text-3)' }}>
                    {query.trim() ? 'Results' : 'Trending'}
                </span>
            </div>

            {noKey && (
                <div className="flex-1 flex flex-col items-center justify-center gap-1 py-8 px-4 text-center">
                    <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                        Add <code className="font-mono text-[11px] px-1 py-0.5 rounded"
                            style={{ background: 'var(--bg-hover)' }}>
                            NEXT_PUBLIC_GIPHY_API_KEY
                        </code> to .env.local
                    </p>
                </div>
            )}

            {!noKey && loading && gifs.length === 0 && (
                <div className="flex-1 flex items-center justify-center">
                    <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-3)' }} />
                </div>
            )}

            {!noKey && !loading && gifs.length === 0 && (
                <div className="flex-1 flex items-center justify-center">
                    <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>Nothing found 😶</p>
                </div>
            )}

            {!noKey && gifs.length > 0 && (
                <div ref={scrollRef} onScroll={onScroll}
                    className="flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
                    <div className="flex gap-1.5">
                        {[col0, col1].map((col, ci) => (
                            <div key={ci} className="flex flex-col gap-1.5 flex-1">
                                {col.map(gif => (
                                    <button key={gif.id} type="button"
                                        onClick={() => onSelect(gif.id)}
                                        className="relative rounded-lg overflow-hidden cursor-pointer group block w-full"
                                        title={gif.title}
                                        style={{ aspectRatio: `${gif.w} / ${gif.h}`, background: 'rgba(255,255,255,0.04)' }}
                                    >
                                        <img src={gif.preview} alt={gif.title} loading="lazy"
                                            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105" />
                                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-150 rounded-lg" />
                                    </button>
                                ))}
                            </div>
                        ))}
                    </div>
                    {hasMore && (
                        <div className="flex justify-center pt-3 pb-1">
                            <Loader2 size={13} className="animate-spin" style={{ color: 'var(--text-3)' }} />
                        </div>
                    )}
                </div>
            )}

            {!noKey && (
                <div className="shrink-0 px-3 py-1 flex justify-end"
                    style={{ borderTop: '1px solid var(--border)' }}>
                    <span className="text-[9px] font-mono uppercase tracking-wider"
                        style={{ color: 'var(--text-3)', opacity: 0.5 }}>
                        Powered by GIPHY
                    </span>
                </div>
            )}
        </div>
    );
}

// ── MediaPicker ───────────────────────────────────────────────────────────────

interface Props {
    onSelectGif:     (id: string) => void;
    onSelectSticker: (sticker: Sticker, pack: StickerPack) => void;
    onClose:         () => void;
    defaultTab?:     Tab;
}

export function MediaPicker({ onSelectGif, onSelectSticker, onClose, defaultTab = 'gif' }: Props) {
    const [tab, setTab] = useState<Tab>(defaultTab);
    const { packs, loading: packsLoading, fetchPacks } = useStickers();

    useEffect(() => {
        if (tab === 'sticker') fetchPacks();
    }, [tab, fetchPacks]);

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', h);
        return () => document.removeEventListener('keydown', h);
    }, [onClose]);

    return (
        <>
            <div className="fixed inset-0 z-40" onClick={onClose} />

            <div
                className="absolute bottom-full right-0 mb-2 z-50 flex flex-col rounded-2xl overflow-hidden shadow-2xl"
                style={{
                    width: 'min(340px, calc(100vw - 24px))',
                    height: 420,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-md)',
                }}
                onClick={e => e.stopPropagation()}
            >
                <div className="flex shrink-0 px-3 pt-2.5 gap-1"
                    style={{ borderBottom: '1px solid var(--border)' }}>
                    {(['gif', 'sticker'] as Tab[]).map(t => (
                        <button
                            key={t}
                            type="button"
                            onClick={() => setTab(t)}
                            className="px-3 py-1.5 rounded-t-lg text-[11px] font-semibold uppercase tracking-wider transition-all duration-100 cursor-pointer"
                            style={{
                                color:      tab === t ? 'var(--accent-bright)' : 'var(--text-3)',
                                background: tab === t ? 'var(--accent-dim)'    : 'transparent',
                                borderBottom: tab === t ? '2px solid var(--accent)' : '2px solid transparent',
                            }}
                        >
                            {t === 'gif' ? 'GIF' : 'Stickers'}
                        </button>
                    ))}
                </div>

                <div className="flex-1 min-h-0">
                    {tab === 'gif' && (
                        <GifTab onSelect={id => { onSelectGif(id); onClose(); }} />
                    )}

                    {tab === 'sticker' && (
                        packsLoading && packs.length === 0 ? (
                            <div className="flex items-center justify-center h-full">
                                <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-3)' }} />
                            </div>
                        ) : (
                            <StickerPicker
                                packs={packs}
                                onSelect={(sticker, pack) => { onSelectSticker(sticker, pack); onClose(); }}
                            />
                        )
                    )}
                </div>
            </div>
        </>
    );
}
