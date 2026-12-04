// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppearanceProvider } from '@/src/context/AppearanceProvider';
import { appearanceKey } from '@/src/lib/ui/appearance';
import { useAuthStore } from '@/src/store/useAuthStore';
import type { User } from '@/src/types/auth.types';
import { Wallpaper } from './Wallpaper';

const photo = vi.hoisted(() => ({ url: null as string | null }));
vi.mock('@/src/hooks/useWallpaperPhoto', () => ({
    useWallpaperPhoto: () => ({ url: photo.url, ready: true, setPhoto: vi.fn(), removePhoto: vi.fn() }),
}));

afterEach(() => { cleanup(); localStorage.clear(); photo.url = null; });

function renderWith(stored: object) {
    // Appearance is per account: sign in as account 1 and store its choice.
    localStorage.setItem(appearanceKey(1), JSON.stringify(stored));
    useAuthStore.setState({ user: { id: 1 } as User, accessToken: 't', _hasHydrated: true });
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

    it('photo with no stored photo falls back to the sky', async () => {
        renderWith({ wallpaper: 'photo' });
        expect(screen.queryByTestId('wp-sky')).not.toBeNull();
        expect(screen.queryByTestId('wp-photo')).toBeNull();
    });

    it('photo shows the stored picture, without sky or pattern', () => {
        photo.url = 'blob:test/1';
        renderWith({ wallpaper: 'photo' });
        expect(screen.getByTestId('wp-photo').getAttribute('src')).toBe('blob:test/1');
        expect(screen.queryByTestId('wp-sky')).toBeNull();
        expect(screen.queryByTestId('wp-pattern')).toBeNull();
    });
});
