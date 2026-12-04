// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { APPEARANCE_BOOT_SCRIPT } from './appearanceBoot';
import { TEXT_SCALE, TEXT_SIZES, THEME_BG, THEMES } from './appearance';

function boot(stored: string | null) {
    localStorage.clear();
    if (stored !== null) localStorage.setItem('vesper-appearance', stored);
    // The script runs inline in <head>; run it the same way here.
    new Function(APPEARANCE_BOOT_SCRIPT)();
}

beforeEach(() => {
    const h = document.documentElement;
    h.setAttribute('data-theme', 'dusk');
    h.setAttribute('data-wallpaper', 'pattern');
    h.removeAttribute('data-twinkle');
    h.removeAttribute('data-text-size');
    h.style.removeProperty('--msg-scale');
    document.head.innerHTML = '<meta name="theme-color" content="#17122a">';
});

describe('APPEARANCE_BOOT_SCRIPT', () => {
    it('applies a valid stored appearance', () => {
        boot('{"theme":"midnight","wallpaper":"sky","twinkle":false}');
        const h = document.documentElement;
        expect(h.dataset.theme).toBe('midnight');
        expect(h.dataset.wallpaper).toBe('sky');
        expect(h.dataset.twinkle).toBe('off');
        expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#070b18');
    });

    it.each([
        ['garbage'], ['null'], ['[1]'], ['"dusk"'],
        ['{"theme":"toString"}'], ['{"theme":"__proto__"}'], ['{"theme":{"x":1},"wallpaper":"video"}'],
    ])('keeps defaults for %s without throwing', (stored) => {
        expect(() => boot(stored)).not.toThrow();
        expect(document.documentElement.dataset.theme).toBe('dusk');
        expect(document.documentElement.dataset.wallpaper).toBe('pattern');
    });

    it.each(THEMES)('sets theme-color to THEME_BG for %s', (theme) => {
        boot(JSON.stringify({ theme }));
        expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe(THEME_BG[theme]);
    });

    it('uses the lighter night-violet background for dusk', () => {
        expect(THEME_BG.dusk).toBe('#17122a');
    });

    it('does nothing when nothing is stored', () => {
        boot(null);
        expect(document.documentElement.dataset.theme).toBe('dusk');
    });

    it('applies the photo wallpaper and the text size before first paint', () => {
        boot('{"textSize":"xl","wallpaper":"photo"}');
        const h = document.documentElement;
        expect(h.dataset.textSize).toBe('xl');
        expect(h.style.getPropertyValue('--msg-scale')).toBe('1.25');
        expect(h.dataset.wallpaper).toBe('photo');
    });

    it.each(['"__proto__"', '"toString"', '7', '"huge"'])('ignores textSize %s', (v) => {
        boot(`{"textSize":${v}}`);
        expect(document.documentElement.dataset.textSize).toBeUndefined();
        expect(document.documentElement.style.getPropertyValue('--msg-scale')).toBe('');
    });

    it.each(TEXT_SIZES)('uses TEXT_SCALE for %s', (size) => {
        boot(JSON.stringify({ textSize: size }));
        expect(document.documentElement.style.getPropertyValue('--msg-scale')).toBe(String(TEXT_SCALE[size]));
    });
});
