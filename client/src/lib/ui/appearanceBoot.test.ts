// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { APPEARANCE_BOOT_SCRIPT } from './appearanceBoot';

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
    document.head.innerHTML = '<meta name="theme-color" content="#0d0a1c">';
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
        ['{"theme":"toString"}'], ['{"theme":"__proto__"}'], ['{"theme":{"x":1},"wallpaper":"photo"}'],
    ])('keeps defaults for %s without throwing', (stored) => {
        expect(() => boot(stored)).not.toThrow();
        expect(document.documentElement.dataset.theme).toBe('dusk');
        expect(document.documentElement.dataset.wallpaper).toBe('pattern');
    });

    it('does nothing when nothing is stored', () => {
        boot(null);
        expect(document.documentElement.dataset.theme).toBe('dusk');
    });
});
