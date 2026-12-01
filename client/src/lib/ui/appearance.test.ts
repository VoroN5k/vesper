import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, parseAppearance } from './appearance';

describe('parseAppearance', () => {
    it('returns defaults for null', () => {
        expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    });

    it('returns defaults for non-JSON', () => {
        expect(parseAppearance('not json')).toEqual(DEFAULT_APPEARANCE);
    });

    it('accepts a fully valid value', () => {
        expect(parseAppearance('{"theme":"midnight","wallpaper":"sky","twinkle":false}'))
            .toEqual({ theme: 'midnight', wallpaper: 'sky', twinkle: false });
    });

    it('falls back per field and keeps valid fields', () => {
        expect(parseAppearance('{"theme":"light"}')).toEqual(DEFAULT_APPEARANCE);
        expect(parseAppearance('{"theme":"light","wallpaper":"plain"}'))
            .toEqual({ theme: 'dusk', wallpaper: 'plain', twinkle: true });
    });

    it('ignores a non-boolean twinkle', () => {
        expect(parseAppearance('{"twinkle":"yes"}').twinkle).toBe(true);
    });

    it('ignores __proto__ keys and does not pollute prototypes', () => {
        expect(parseAppearance('{"__proto__":{"theme":"midnight"}}')).toEqual(DEFAULT_APPEARANCE);
        expect(({} as Record<string, unknown>).theme).toBeUndefined();
    });

    it('returns defaults for arrays and primitives', () => {
        expect(parseAppearance('[1,2]')).toEqual(DEFAULT_APPEARANCE);
        expect(parseAppearance('"dusk"')).toEqual(DEFAULT_APPEARANCE);
        expect(parseAppearance('null')).toEqual(DEFAULT_APPEARANCE);
    });

    it('returns a fresh object each time', () => {
        const a = parseAppearance(null);
        a.theme = 'afterglow';
        expect(parseAppearance(null).theme).toBe('dusk');
    });
});
