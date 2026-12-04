// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { AppearanceProvider } from '@/src/context/AppearanceProvider';
import { mockMatchMedia } from '@/src/components/landing/testUtils';
import { useAuthStore } from '@/src/store/useAuthStore';
import type { User } from '@/src/types/auth.types';
import { AppearanceScreen } from './AppearanceScreen';

const photo = vi.hoisted(() => ({
    url: null as string | null,
    setPhoto: vi.fn(),
    removePhoto: vi.fn(),
}));
vi.mock('@/src/hooks/useWallpaperPhoto', () => ({
    useWallpaperPhoto: () => ({ url: photo.url, ready: true, setPhoto: photo.setPhoto, removePhoto: photo.removePhoto }),
}));

const html = () => document.documentElement;
const a = en.appearance;

function renderScreen() {
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <AppearanceProvider><AppearanceScreen /></AppearanceProvider>
        </NextIntlClientProvider>,
    );
}

beforeEach(() => {
    localStorage.clear();
    mockMatchMedia(false);
    photo.url = null;
    photo.setPhoto.mockReset();
    photo.removePhoto.mockReset().mockResolvedValue(undefined);
    useAuthStore.setState({ user: { id: 1 } as User, accessToken: 't', _hasHydrated: true });
});
afterEach(cleanup);

const fileInput = () => screen.getByTestId('photo-input') as HTMLInputElement;
const choose = async (file: File) => {
    await act(async () => { fireEvent.change(fileInput(), { target: { files: [file] } }); });
};

describe('AppearanceScreen', () => {
    it('picking a theme marks it and applies it', () => {
        renderScreen();
        const midnight = screen.getByRole('button', { name: a.theme.midnight });
        fireEvent.click(midnight);
        expect(midnight.getAttribute('aria-pressed')).toBe('true');
        expect(html().dataset.theme).toBe('midnight');
    });

    it('the text size slider sets the size and names it', () => {
        renderScreen();
        const slider = screen.getByRole('slider', { name: a.textSizeLabel });
        fireEvent.change(slider, { target: { value: '4' } });
        expect(html().dataset.textSize).toBe('xl');
        expect(slider.getAttribute('aria-valuetext')).toBe(a.textSize.xl);
    });

    it('the file picker accepts only JPG, PNG and WebP', () => {
        renderScreen();
        expect(fileInput().getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');
    });

    it('a refused photo shows why and leaves the wallpaper alone', async () => {
        photo.setPhoto.mockResolvedValue('type');
        renderScreen();
        await choose(new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }));
        expect(screen.getByRole('alert').textContent).toBe(a.photo.error.type);
        expect(html().dataset.wallpaper).toBe('pattern');
    });

    it('a good photo becomes the wallpaper', async () => {
        photo.setPhoto.mockResolvedValue('ok');
        renderScreen();
        await choose(new File([new Uint8Array(10)], 'p.jpg', { type: 'image/jpeg' }));
        expect(html().dataset.wallpaper).toBe('photo');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('Remove photo deletes it and goes back to the sky', async () => {
        photo.url = 'blob:test/1';
        localStorage.setItem('vesper-appearance:u1', '{"wallpaper":"photo"}');
        renderScreen();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: a.photo.remove })); });
        expect(photo.removePhoto).toHaveBeenCalled();
        expect(html().dataset.wallpaper).toBe('sky');
    });

    it('with no photo there is nothing to remove', () => {
        renderScreen();
        expect(screen.queryByRole('button', { name: a.photo.remove })).toBeNull();
    });

    it('reduced motion turns the twinkle switch off and says why', () => {
        mockMatchMedia(true);
        renderScreen();
        const sw = screen.getByRole('switch', { name: a.twinkle }) as HTMLInputElement;
        expect(sw.disabled).toBe(true);
        expect(screen.getByText(a.twinkleReduced)).toBeTruthy();
    });

    it('the preview shows both bubbles', () => {
        renderScreen();
        expect(screen.getByText(a.preview.incoming)).toBeTruthy();
        expect(screen.getByText(a.preview.outgoing)).toBeTruthy();
    });
});
