// Local appearance preferences (theme, wallpaper, twinkle, message text size). Stored on the
// device per account in localStorage and read back as hostile input: anything unknown falls
// back to the default, field by field.

export const THEMES = ['dusk', 'midnight', 'afterglow'] as const;
export const WALLPAPERS = ['pattern', 'sky', 'plain', 'photo'] as const;
export const TEXT_SIZES = ['xs', 's', 'm', 'l', 'xl'] as const;

export type ThemeId = (typeof THEMES)[number];
export type WallpaperId = (typeof WALLPAPERS)[number];
export type TextSizeId = (typeof TEXT_SIZES)[number];

/** Message text size as a factor of the base size (17 px phone, 16 px desktop). */
export const TEXT_SCALE: Readonly<Record<TextSizeId, number>> = Object.freeze({
    xs: 0.88, s: 0.94, m: 1, l: 1.12, xl: 1.25,
});

export interface Appearance {
    theme: ThemeId;
    wallpaper: WallpaperId;
    twinkle: boolean;
    textSize: TextSizeId;
}

/**
 * The copy the inline boot script paints before React knows who is signed in: the signed-in
 * account's appearance, removed on sign-out. Each account's own value is under appearanceKey().
 */
export const APPEARANCE_KEY = 'vesper-appearance';

export function appearanceKey(userId: number): string {
    return `${APPEARANCE_KEY}:u${userId}`;
}

/** A user id we can key storage by; anything else counts as signed out. */
export function isAccountId(id: unknown): id is number {
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
}

export const DEFAULT_APPEARANCE: Readonly<Appearance> = Object.freeze({
    theme: 'dusk',
    wallpaper: 'pattern',
    twinkle: true,
    textSize: 'm',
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
    const textSize = ownField(parsed, 'textSize');
    if (oneOf(THEMES, theme)) result.theme = theme;
    if (oneOf(WALLPAPERS, wallpaper)) result.wallpaper = wallpaper;
    if (typeof twinkle === 'boolean') result.twinkle = twinkle;
    if (oneOf(TEXT_SIZES, textSize)) result.textSize = textSize;
    return result;
}

/** Background colour of each theme, used for the browser `theme-color`. */
export const THEME_BG: Record<ThemeId, string> = {
    dusk: '#17122a',
    midnight: '#070b18',
    afterglow: '#140a16',
};
