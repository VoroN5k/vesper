'use client';

import { useState } from 'react';
import { Plus, Check, Loader2 } from 'lucide-react';
import { StickerPack, Sticker } from '@/src/types/sticker.types';
import { useDiscoverPacks }     from '@/src/hooks/useStickers';

interface Props {
    packs:    StickerPack[];
    onSelect: (sticker: Sticker, pack: StickerPack) => void;
}

export function StickerPicker({ packs, onSelect }: Props) {
    const [activePackId, setActivePackId]   = useState<string>(packs[0]?.id ?? '');
    const [showDiscover, setShowDiscover]   = useState(false);

    const activePack = packs.find(p => p.id === activePackId) ?? packs[0];

    if (showDiscover) {
        return <DiscoverView onBack={() => setShowDiscover(false)} />;
    }

    return (
        <div className="flex flex-col h-full">
            <div
                className="flex gap-1 px-2 pt-1 pb-1 shrink-0 overflow-x-auto"
                style={{ borderBottom: '1px solid var(--border)' }}
            >
                {packs.map(pack => (
                    <button
                        key={pack.id}
                        type="button"
                        onClick={() => setActivePackId(pack.id)}
                        className="shrink-0 w-8 h-8 rounded-lg overflow-hidden transition-all duration-100"
                        style={{
                            outline: activePackId === pack.id ? '2px solid var(--accent)' : '2px solid transparent',
                            outlineOffset: '1px',
                        }}
                        title={pack.name}
                    >
                        <img src={pack.thumbnailUrl} alt={pack.name} className="w-full h-full object-cover" />
                    </button>
                ))}
                <button
                    type="button"
                    onClick={() => setShowDiscover(true)}
                    className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center transition-all duration-100 cursor-pointer"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border)', color: 'var(--text-3)' }}
                    title="Add packs"
                >
                    <Plus size={14} />
                </button>
            </div>

            {activePack && (
                <div className="flex-1 overflow-y-auto p-2 custom-scrollbar">
                    <p className="text-[9px] uppercase tracking-wider font-semibold px-1 pb-1.5"
                        style={{ color: 'var(--text-3)' }}>
                        {activePack.name}
                    </p>
                    <div className="grid grid-cols-4 gap-1">
                        {activePack.stickers.map(sticker => (
                            <button
                                key={sticker.id}
                                type="button"
                                onClick={() => onSelect(sticker, activePack)}
                                className="aspect-square rounded-xl flex items-center justify-center cursor-pointer transition-all duration-100 group p-1"
                                style={{ background: 'transparent' }}
                                onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.06)'}
                                onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                                title={sticker.name}
                            >
                                <img
                                    src={sticker.url}
                                    alt={sticker.name}
                                    loading="lazy"
                                    className="w-full h-full object-contain transition-transform duration-150 group-hover:scale-110"
                                />
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

function DiscoverView({ onBack }: { onBack: () => void }) {
    const { packs, loading, install, uninstall } = useDiscoverPacks();
    const [busy, setBusy] = useState<string | null>(null);

    const toggle = async (pack: StickerPack) => {
        setBusy(pack.id);
        try {
            if (pack.isInstalled) await uninstall(pack.id);
            else                  await install(pack.id);
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="flex flex-col h-full">
            <div className="flex items-center gap-2 px-3 py-2 shrink-0"
                style={{ borderBottom: '1px solid var(--border)' }}>
                <button
                    type="button"
                    onClick={onBack}
                    className="text-[11px] cursor-pointer transition-colors"
                    style={{ color: 'var(--accent-bright)' }}
                >
                    ← Back
                </button>
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-2)' }}>
                    Sticker store
                </span>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar">
                {loading && (
                    <div className="flex items-center justify-center py-10">
                        <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-3)' }} />
                    </div>
                )}
                {!loading && packs.length === 0 && (
                    <p className="text-center py-10 text-[12px]" style={{ color: 'var(--text-3)' }}>
                        No packs available
                    </p>
                )}
                {packs.map(pack => (
                    <div key={pack.id}
                        className="flex items-center gap-3 px-3 py-2.5 transition-colors"
                        style={{ borderBottom: '1px solid var(--border)' }}
                        onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'}
                        onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                    >
                        <img src={pack.thumbnailUrl} alt={pack.name}
                            className="w-10 h-10 rounded-xl object-cover shrink-0" />
                        <div className="flex-1 min-w-0">
                            <p className="text-[12px] font-medium truncate" style={{ color: 'var(--text-1)' }}>
                                {pack.name}
                            </p>
                            {pack.description && (
                                <p className="text-[11px] truncate" style={{ color: 'var(--text-3)' }}>
                                    {pack.description}
                                </p>
                            )}
                            <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>
                                {pack.stickers.length} stickers
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => toggle(pack)}
                            disabled={busy === pack.id}
                            className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-100 cursor-pointer disabled:opacity-50"
                            style={{
                                background: pack.isInstalled ? 'var(--accent-dim)' : 'rgba(255,255,255,0.06)',
                                border: pack.isInstalled ? '1px solid var(--border-accent)' : '1px solid var(--border)',
                                color: pack.isInstalled ? 'var(--accent-bright)' : 'var(--text-2)',
                            }}
                        >
                            {busy === pack.id
                                ? <Loader2 size={12} className="animate-spin" />
                                : pack.isInstalled ? <Check size={12} /> : <Plus size={12} />
                            }
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
}
