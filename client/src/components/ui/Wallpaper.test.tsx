// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppearanceProvider } from '@/src/context/AppearanceProvider';
import { APPEARANCE_KEY } from '@/src/lib/ui/appearance';
import { Wallpaper } from './Wallpaper';

afterEach(() => { cleanup(); localStorage.clear(); });

function renderWith(stored: object) {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(stored));
    render(<AppearanceProvider><div style={{ position: 'relative' }}><Wallpaper /></div></AppearanceProvider>);
}

describe('Wallpaper', () => {
    it('pattern shows sky and pattern', () => {
        renderWith({ wallpaper: 'pattern', twinkle: false });
        expect(screen.queryByTestId('wp-sky')).not.toBeNull();
        expect(screen.queryByTestId('wp-pattern')).not.toBeNull();
    });

    it('sky shows only the sky', () => {
        renderWith({ wallpaper: 'sky' });
        expect(screen.queryByTestId('wp-sky')).not.toBeNull();
        expect(screen.queryByTestId('wp-pattern')).toBeNull();
    });

    it('plain shows neither', () => {
        renderWith({ wallpaper: 'plain' });
        expect(screen.queryByTestId('wp-sky')).toBeNull();
        expect(screen.queryByTestId('wp-pattern')).toBeNull();
    });

    it('twinkle layer follows the setting on the pattern', () => {
        renderWith({ wallpaper: 'pattern', twinkle: true });
        expect(screen.queryByTestId('wp-twinkle')).not.toBeNull();
        cleanup();
        renderWith({ wallpaper: 'pattern', twinkle: false });
        expect(screen.queryByTestId('wp-twinkle')).toBeNull();
    });

    it('is hidden from assistive tech and does not catch clicks', () => {
        renderWith({});
        const root = screen.getByTestId('wallpaper');
        expect(root.getAttribute('aria-hidden')).toBe('true');
        expect(root.style.pointerEvents).toBe('none');
    });
});
