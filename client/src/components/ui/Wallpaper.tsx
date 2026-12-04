'use client';

import { useId } from 'react';
import { useAppearance } from '@/src/context/AppearanceProvider';
import { useWallpaperPhoto } from '@/src/hooks/useWallpaperPhoto';

// Positions (percent of the area) of the twinkling stars; fixed so the layout never jumps.
const STARS: ReadonlyArray<{ x: number; y: number; s: number; d: number; delay: number }> = [
    { x: 12, y: 18, s: 9,  d: 4.2, delay: 0 },
    { x: 78, y: 9,  s: 7,  d: 5.1, delay: 1.3 },
    { x: 55, y: 34, s: 6,  d: 3.6, delay: 2.1 },
    { x: 88, y: 52, s: 8,  d: 4.8, delay: 0.7 },
    { x: 22, y: 63, s: 6,  d: 5.6, delay: 2.8 },
    { x: 66, y: 77, s: 9,  d: 4.4, delay: 1.8 },
    { x: 9,  y: 88, s: 7,  d: 3.9, delay: 3.4 },
];

const STAR_PATH = 'M0 -1 L0.22 -0.22 L1 0 L0.22 0.22 L0 1 L-0.22 0.22 L-1 0 L-0.22 -0.22 Z';

/** Vesper wallpaper: theme sky gradient, own line pattern, optional twinkling stars. */
export function Wallpaper({ className }: { className?: string }) {
    const { appearance } = useAppearance();
    const patternId = `wp-${useId().replace(/:/g, '')}`;
    const { url: photoUrl } = useWallpaperPhoto();
    // The photo wallpaper without a stored photo (storage cleared, another browser) is the sky.
    const showPhoto = appearance.wallpaper === 'photo' && !!photoUrl;
    const showSky = appearance.wallpaper !== 'plain' && !showPhoto;
    const showPattern = appearance.wallpaper === 'pattern';

    return (
        <div data-testid="wallpaper" aria-hidden="true" className={className}
             style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', background: 'var(--bg-base)' }}>
            {showSky && (
                <div data-testid="wp-sky" style={{
                    position: 'absolute', inset: 0,
                    background: 'radial-gradient(120% 90% at 80% 0%, var(--sky-1) 0%, var(--sky-2) 55%, var(--sky-3) 100%)',
                }} />
            )}
            {showPhoto && (
                <>
                    {/* Kept on this device only; a blob: URL, never uploaded. */}
                    {/* eslint-disable-next-line @next/next/no-img-element -- local blob: URL, next/image cannot optimise it */}
                    <img data-testid="wp-photo" src={photoUrl!} alt="" draggable={false}
                         style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                    <div style={{ position: 'absolute', inset: 0, background: 'var(--bg-base)', opacity: 0.35 }} />
                </>
            )}
            {showPattern && (
                <svg data-testid="wp-pattern" width="100%" height="100%" style={{ position: 'absolute', inset: 0 }}>
                    <defs>
                        <pattern id={patternId} width="120" height="120" patternUnits="userSpaceOnUse">
                            <g fill="none" stroke="var(--pattern-stroke)" strokeOpacity="var(--pattern-opacity)" strokeWidth="1.3"
                               strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20 8 L22 16 L30 18 L22 20 L20 28 L18 20 L10 18 L18 16 Z" />
                                <path d="M78 14 a12 12 0 1 0 12 16 a9 9 0 1 1 -12 -16 z" />
                                <rect x="44" y="58" width="16" height="13" rx="3" />
                                <path d="M47 58 v-4 a5 5 0 0 1 10 0 v4" />
                                <path d="M96 64 q14 -16 4 -30 q-14 10 -4 30 z M96 64 l-6 8" />
                                <circle cx="8" cy="62" r="1.4" />
                                <circle cx="66" cy="20" r="1.2" />
                                <circle cx="112" cy="96" r="1.4" />
                                <path d="M30 96 l1 4 l4 1 l-4 1 l-1 4 l-1 -4 l-4 -1 l4 -1 z" />
                                <circle cx="70" cy="104" r="4" />
                                <circle cx="80" cy="104" r="4" />
                                <path d="M73 98 l-3 -4 M77 98 l3 -4 M75 108 l0 2" />
                            </g>
                        </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill={`url(#${patternId})`} />
                </svg>
            )}
            {showPattern && appearance.twinkle && (
                <svg data-testid="wp-twinkle" className="wp-twinkle" width="100%" height="100%"
                     style={{ position: 'absolute', inset: 0 }}>
                    {STARS.map((st, i) => (
                        <svg key={i} x={`${st.x}%`} y={`${st.y}%`} overflow="visible">
                            <path d={STAR_PATH} transform={`scale(${st.s})`} fill="var(--highlight)"
                                  className="wp-star" style={{ animationDuration: `${st.d}s`, animationDelay: `${st.delay}s` }} />
                        </svg>
                    ))}
                </svg>
            )}
        </div>
    );
}
