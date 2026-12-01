'use client';

import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { useAppearance } from '@/src/context/AppearanceProvider';
import { THEMES, WALLPAPERS, type ThemeId, type WallpaperId } from '@/src/lib/ui/appearance';

// Swatch colours per theme: background, own bubble, other bubble.
const SWATCH: Record<ThemeId, { bg: string; mine: string; them: string }> = {
    dusk:      { bg: '#1a1233', mine: 'linear-gradient(135deg,#8b5cf6,#c084fc)', them: '#2c224a' },
    midnight:  { bg: '#0e1730', mine: 'linear-gradient(135deg,#2563eb,#38bdf8)', them: '#1a2846' },
    afterglow: { bg: '#2a1528', mine: 'linear-gradient(135deg,#e11d74,#fb923c)', them: '#3a1e32' },
};

const WALLPAPER_BG: Record<WallpaperId, string> = {
    pattern: 'radial-gradient(120% 90% at 85% 0%, var(--sky-1), var(--sky-2) 55%, var(--sky-3))',
    sky:     'radial-gradient(120% 90% at 85% 0%, var(--sky-1), var(--sky-2) 55%, var(--sky-3))',
    plain:   'var(--bg-base)',
};

/** Theme, wallpaper and twinkle choice. The full Appearance screen with live preview is part 3. */
export function AppearancePicker() {
    const t = useTranslations('appearance');
    const { appearance, setAppearance } = useAppearance();

    return (
        <div className="p-4 space-y-5">
            <div>
                <p className="text-[12px] uppercase tracking-wider mb-2" style={{ color: 'var(--text-3)' }}>{t('themeLabel')}</p>
                <div className="flex gap-3">
                    {THEMES.map(id => {
                        const s = SWATCH[id];
                        const active = appearance.theme === id;
                        return (
                            <button key={id} type="button" onClick={() => setAppearance({ theme: id })}
                                    aria-pressed={active}
                                    className="w-[72px] text-center text-[12px] cursor-pointer transition-transform active:scale-95">
                                <span className="relative block h-[78px] rounded-2xl overflow-hidden mb-1.5"
                                      style={{ background: s.bg, outline: active ? '2px solid var(--highlight)' : '2px solid transparent', outlineOffset: 2 }}>
                                    <span className="absolute right-2 top-3 w-8 h-3 rounded-md" style={{ background: s.mine }} />
                                    <span className="absolute left-2 top-8 w-6 h-3 rounded-md" style={{ background: s.them }} />
                                    {active && (
                                        <span className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full flex items-center justify-center star-fill">
                                            <Check size={10} className="text-white" />
                                        </span>
                                    )}
                                </span>
                                <span style={{ color: active ? 'var(--highlight)' : 'var(--text-2)' }}>{t(`theme.${id}`)}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div>
                <p className="text-[12px] uppercase tracking-wider mb-2" style={{ color: 'var(--text-3)' }}>{t('wallpaperLabel')}</p>
                <div className="grid grid-cols-3 gap-2">
                    {WALLPAPERS.map(id => {
                        const active = appearance.wallpaper === id;
                        return (
                            <button key={id} type="button" onClick={() => setAppearance({ wallpaper: id })}
                                    aria-pressed={active}
                                    className="h-16 rounded-xl text-[11px] flex items-end justify-center pb-1.5 cursor-pointer transition-transform active:scale-95"
                                    style={{ background: WALLPAPER_BG[id], color: 'var(--text-1)', outline: active ? '2px solid var(--highlight)' : '2px solid transparent', outlineOffset: 2 }}>
                                {t(`wallpaper.${id}`)}
                            </button>
                        );
                    })}
                </div>
            </div>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[14px]" style={{ color: 'var(--text-1)' }}>{t('twinkle')}</span>
                <input type="checkbox" role="switch" checked={appearance.twinkle}
                       onChange={e => setAppearance({ twinkle: e.target.checked })}
                       className="w-5 h-5 accent-[var(--accent)] cursor-pointer" />
            </label>
        </div>
    );
}
