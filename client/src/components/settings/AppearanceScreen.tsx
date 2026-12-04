'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ImagePlus } from 'lucide-react';
import { useAppearance } from '@/src/context/AppearanceProvider';
import { useReducedMotion } from '@/src/hooks/useReducedMotion';
import { useWallpaperPhoto, type SetPhotoResult } from '@/src/hooks/useWallpaperPhoto';
import { TEXT_SIZES, THEMES, WALLPAPERS, type ThemeId, type WallpaperId } from '@/src/lib/ui/appearance';
import { PHOTO_TYPES } from '@/src/lib/ui/wallpaperPhoto';
import { Wallpaper } from '@/src/components/ui/Wallpaper';

// Swatch colours per theme: background, own bubble, other bubble.
const SWATCH: Record<ThemeId, { bg: string; mine: string; them: string }> = {
    dusk:      { bg: '#241a40', mine: '#7c5ce0', them: '#2a2440' },
    midnight:  { bg: '#0e1730', mine: 'linear-gradient(135deg,#2563eb,#38bdf8)', them: '#1a2846' },
    afterglow: { bg: '#2a1528', mine: 'linear-gradient(135deg,#e11d74,#fb923c)', them: '#3a1e32' },
};

const SKY = 'radial-gradient(120% 90% at 85% 0%, var(--sky-1), var(--sky-2) 55%, var(--sky-3))';
const TILE_BG: Record<Exclude<WallpaperId, 'photo'>, string> = { pattern: SKY, sky: SKY, plain: 'var(--bg-base)' };

const ring = (active: boolean) => ({ outline: active ? '2px solid var(--highlight)' : '2px solid transparent', outlineOffset: 2 });

function Label({ children }: { children: React.ReactNode }) {
    return <p className="text-[12px] uppercase tracking-wider mb-2" style={{ color: 'var(--text-3)' }}>{children}</p>;
}

/** A small chat over the chosen wallpaper, at the chosen theme and text size. */
function Preview() {
    const t = useTranslations('appearance.preview');
    const { appearance } = useAppearance();
    return (
        <div aria-label={t('label')} role="img"
             className="relative h-[210px] rounded-2xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
            <Wallpaper />
            <div className="absolute inset-x-0 top-0 h-11 flex items-center gap-2.5 px-3"
                 style={{ background: 'color-mix(in srgb, var(--bg-surface) 85%, transparent)', borderBottom: '1px solid var(--border)' }}>
                <span className="w-7 h-7 rounded-full star-fill flex items-center justify-center text-[12px] text-white font-semibold">
                    {t('name').slice(0, 1)}
                </span>
                <span className="text-[14px] font-medium" style={{ color: 'var(--text-1)' }}>{t('name')}</span>
            </div>
            <div className="absolute inset-x-0 bottom-0 p-3 flex flex-col gap-1.5" aria-hidden="true">
                <span className="msg-text self-start max-w-[78%] px-3 py-1.5 rounded-2xl rounded-bl-md leading-[1.3]"
                      style={{ background: 'var(--bubble-them)', color: 'var(--text-1)' }}>{t('incoming')}</span>
                <span className="msg-text relative self-end max-w-[78%] px-3 py-1.5 rounded-2xl rounded-br-md leading-[1.3] text-white"
                      style={{ background: 'var(--bubble-mine)' }}>
                    {t('outgoing')}
                    {appearance.twinkle && <span className="evening-glint absolute -top-1.5 -right-1.5 text-[13px]">✦</span>}
                </span>
            </div>
        </div>
    );
}

/** Settings → Appearance: preview, theme, wallpaper (own photo too), twinkle, text size. */
export function AppearanceScreen() {
    const t = useTranslations('appearance');
    const { appearance, setAppearance } = useAppearance();
    const reduced = useReducedMotion();
    const photo = useWallpaperPhoto();
    const input = useRef<HTMLInputElement>(null);
    const [error, setError] = useState<Exclude<SetPhotoResult, 'ok'> | null>(null);
    const [busy, setBusy] = useState(false);

    const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // choosing the same file again still fires change
        if (!file) return;
        setBusy(true);
        const result = await photo.setPhoto(file);
        setBusy(false);
        if (result === 'ok') {
            setError(null);
            setAppearance({ wallpaper: 'photo' });
        } else {
            setError(result);
        }
    };

    const onPhotoTile = () => {
        if (photo.url && appearance.wallpaper !== 'photo') setAppearance({ wallpaper: 'photo' });
        else input.current?.click();
    };

    const onRemove = async () => {
        await photo.removePhoto();
        setError(null);
        if (appearance.wallpaper === 'photo') setAppearance({ wallpaper: 'sky' });
    };

    const sizeIndex = TEXT_SIZES.indexOf(appearance.textSize);
    const photoActive = appearance.wallpaper === 'photo' && !!photo.url;

    return (
        <div className="p-4 space-y-6">
            <Preview />

            <div>
                <Label>{t('themeLabel')}</Label>
                <div className="flex gap-3">
                    {THEMES.map(id => {
                        const s = SWATCH[id];
                        const active = appearance.theme === id;
                        return (
                            <button key={id} type="button" onClick={() => setAppearance({ theme: id })}
                                    aria-pressed={active} aria-label={t(`theme.${id}`)}
                                    className="w-[72px] text-center text-[12px] cursor-pointer transition-transform active:scale-95">
                                <span className="relative block h-[78px] rounded-2xl overflow-hidden mb-1.5"
                                      style={{ background: s.bg, ...ring(active) }}>
                                    <span className="absolute right-2 top-3 w-8 h-3 rounded-md" style={{ background: s.mine }} />
                                    <span className="absolute left-2 top-8 w-6 h-3 rounded-md" style={{ background: s.them }} />
                                    {active && (
                                        <span className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full flex items-center justify-center star-fill">
                                            <Check size={10} className="text-white" />
                                        </span>
                                    )}
                                </span>
                                <span aria-hidden="true" style={{ color: active ? 'var(--highlight)' : 'var(--text-2)' }}>{t(`theme.${id}`)}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div>
                <Label>{t('wallpaperLabel')}</Label>
                <div className="grid grid-cols-4 gap-2">
                    {WALLPAPERS.map(id => {
                        if (id === 'photo') {
                            return (
                                <button key={id} type="button" onClick={onPhotoTile} disabled={busy}
                                        aria-pressed={photoActive}
                                        aria-label={photo.url ? (photoActive ? t('photo.change') : t('wallpaper.photo')) : t('photo.add')}
                                        className="relative h-16 rounded-xl overflow-hidden text-[11px] flex flex-col items-center justify-end pb-1.5 cursor-pointer transition-transform active:scale-95 disabled:opacity-60"
                                        style={{ background: 'var(--bg-elevated)', color: 'var(--text-1)', ...ring(photoActive) }}>
                                    {photo.url ? (
                                        // eslint-disable-next-line @next/next/no-img-element -- local blob: URL
                                        <img src={photo.url} alt="" className="absolute inset-0 w-full h-full object-cover" />
                                    ) : (
                                        <ImagePlus size={18} className="mb-auto mt-2.5" style={{ color: 'var(--text-2)' }} />
                                    )}
                                    <span className="relative px-1.5 rounded" style={photo.url ? { background: 'rgba(0,0,0,.45)' } : undefined}>
                                        {t('wallpaper.photo')}
                                    </span>
                                </button>
                            );
                        }
                        const active = appearance.wallpaper === id;
                        return (
                            <button key={id} type="button" onClick={() => setAppearance({ wallpaper: id })}
                                    aria-pressed={active}
                                    className="h-16 rounded-xl text-[11px] flex items-end justify-center pb-1.5 cursor-pointer transition-transform active:scale-95"
                                    style={{ background: TILE_BG[id], color: 'var(--text-1)', ...ring(active) }}>
                                {t(`wallpaper.${id}`)}
                            </button>
                        );
                    })}
                </div>
                <input ref={input} data-testid="photo-input" type="file" hidden
                       accept={PHOTO_TYPES.join(',')} onChange={onFile} />
                {error && <p role="alert" className="mt-2 text-[13px]" style={{ color: 'var(--red)' }}>{t(`photo.error.${error}`)}</p>}
                <div className="mt-2 flex items-start justify-between gap-3">
                    <p className="text-[12.5px]" style={{ color: 'var(--text-3)' }}>{t('photo.note')}</p>
                    {photo.url && (
                        <button type="button" onClick={onRemove}
                                className="shrink-0 text-[13px] font-medium cursor-pointer" style={{ color: 'var(--accent-bright)' }}>
                            {t('photo.remove')}
                        </button>
                    )}
                </div>
            </div>

            <div>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-[14px]" style={{ color: 'var(--text-1)' }}>{t('twinkle')}</span>
                    <input type="checkbox" role="switch" checked={appearance.twinkle && !reduced} disabled={reduced}
                           onChange={e => setAppearance({ twinkle: e.target.checked })}
                           className="w-5 h-5 accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed" />
                </label>
                {reduced && <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-3)' }}>{t('twinkleReduced')}</p>}
            </div>

            <div>
                <Label><span id="text-size-label">{t('textSizeLabel')}</span></Label>
                <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="text-[13px]" style={{ color: 'var(--text-2)' }}>{t('textSample')}</span>
                    <input type="range" min={0} max={TEXT_SIZES.length - 1} step={1} value={sizeIndex}
                           aria-labelledby="text-size-label" aria-valuetext={t(`textSize.${appearance.textSize}`)}
                           onChange={e => {
                               const size = TEXT_SIZES[Number(e.target.value)];
                               if (size) setAppearance({ textSize: size });
                           }}
                           className="flex-1 accent-[var(--accent)] cursor-pointer" />
                    <span aria-hidden="true" className="text-[20px]" style={{ color: 'var(--text-2)' }}>{t('textSample')}</span>
                </div>
            </div>
        </div>
    );
}
