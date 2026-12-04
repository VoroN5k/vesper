import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, TEXT_SCALE, TEXT_SIZES, appearanceKey, parseAppearance } from './appearance';

describe('parseAppearance', () => {
    it('returns defaults for null', () => {
        expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    });

    it('returns defaults for non-JSON', () => {
        expect(parseAppearance('not json')).toEqual(DEFAULT_APPEARANCE);
    });

    it('accepts a fully valid value', () => {
        expect(parseAppearance('{"theme":"midnight","wallpaper":"sky","twinkle":false}'))
            .toEqual({ theme: 'midnight', wallpaper: 'sky', twinkle: false, textSize: 'm' });
    });

    it('falls back per field and keeps valid fields', () => {
        expect(parseAppearance('{"theme":"light"}')).toEqual(DEFAULT_APPEARANCE);
        expect(parseAppearance('{"theme":"light","wallpaper":"plain"}'))
            .toEqual({ theme: 'dusk', wallpaper: 'plain', twinkle: true, textSize: 'm' });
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

    it('keeps the photo wallpaper and every text size', () => {
        expect(parseAppearance('{"wallpaper":"photo"}').wallpaper).toBe('photo');
        for (const size of TEXT_SIZES) expect(parseAppearance(JSON.stringify({ textSize: size })).textSize).toBe(size);
    });

    it.each(['"huge"', '5', 'null', '"__proto__"', '"toString"'])('drops textSize %s to m', (v) => {
        expect(parseAppearance(`{"textSize":${v}}`).textSize).toBe('m');
    });
});

describe('TEXT_SCALE', () => {
    it('has the five agreed steps', () => {
        expect(TEXT_SIZES.map(s => TEXT_SCALE[s])).toEqual([0.88, 0.94, 1, 1.12, 1.25]);
    });
});

describe('appearanceKey', () => {
    it('names one key per account', () => {
        expect(appearanceKey(7)).toBe('vesper-appearance:u7');
    });
});
