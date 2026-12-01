// Local appearance preferences (theme, wallpaper, twinkle). Stored per device in localStorage
// and read back as hostile input: anything unknown falls back to the default, field by field.

export const THEMES = ['dusk', 'midnight', 'afterglow'] as const;
export const WALLPAPERS = ['pattern', 'sky', 'plain'] as const;

export type ThemeId = (typeof THEMES)[number];
export type WallpaperId = (typeof WALLPAPERS)[number];

export interface Appearance {
    theme: ThemeId;
    wallpaper: WallpaperId;
    twinkle: boolean;
}

export const APPEARANCE_KEY = 'vesper-appearance';

export const DEFAULT_APPEARANCE: Readonly<Appearance> = Object.freeze({
    theme: 'dusk',
    wallpaper: 'pattern',
    twinkle: true,
});

function oneOf<T extends string>(list: readonly T[], value: unknown): value is T {
    return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function ownField(obj: object, key: string): unknown {
    return Object.prototype.hasOwnProperty.call(obj, key)
        ? (obj as Record<string, unknown>)[key]
        : undefined;
}

export function parseAppearance(raw: string | null): Appearance {
    const result: Appearance = { ...DEFAULT_APPEARANCE };
    if (raw === null) return result;

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return result;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return result;

    const theme = ownField(parsed, 'theme');
    const wallpaper = ownField(parsed, 'wallpaper');
    const twinkle = ownField(parsed, 'twinkle');
    if (oneOf(THEMES, theme)) result.theme = theme;
    if (oneOf(WALLPAPERS, wallpaper)) result.wallpaper = wallpaper;
    if (typeof twinkle === 'boolean') result.twinkle = twinkle;
    return result;
}

/** Background colour of each theme, used for the browser `theme-color`. */
export const THEME_BG: Record<ThemeId, string> = {
    dusk: '#0d0a1c',
    midnight: '#070b18',
    afterglow: '#140a16',
};
