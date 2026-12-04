// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => new Map<string, unknown>());
vi.mock('./photoDb', () => ({
    idbGet: async (key: string) => db.get(key),
    idbPut: async (key: string, value: unknown) => { db.set(key, value); },
    idbDelete: async (key: string) => { db.delete(key); },
}));

import { PHOTO_MAX_BYTES, checkPhoto, deletePhoto, fitWithin, loadPhoto, savePhoto } from './wallpaperPhoto';

const file = (type: string, size = 1024) => new File([new Uint8Array(size)], 'x', { type });

beforeEach(() => db.clear());

describe('fitWithin', () => {
    it('scales the long side down to the limit', () => {
        expect(fitWithin(5000, 2500, 2560)).toEqual({ w: 2560, h: 1280 });
    });
    it('never scales up', () => {
        expect(fitWithin(800, 600, 2560)).toEqual({ w: 800, h: 600 });
    });
    it('keeps at least one pixel', () => {
        expect(fitWithin(1, 9000, 2560)).toEqual({ w: 1, h: 2560 });
    });
});

describe('checkPhoto', () => {
    it.each(['image/svg+xml', 'image/gif', '', 'text/html'])('refuses type %p', (type) => {
        expect(checkPhoto(file(type))).toBe('type');
    });
    it('refuses a file over the limit', () => {
        expect(checkPhoto(file('image/jpeg', PHOTO_MAX_BYTES + 1))).toBe('size');
    });
    it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', (type) => {
        expect(checkPhoto(file(type, 3 * 1024 * 1024))).toBe('ok');
    });
});

describe('photo storage', () => {
    const jpeg = new Blob([new Uint8Array(10)], { type: 'image/jpeg' });

    it('keeps each account\'s photo apart', async () => {
        await savePhoto(1, jpeg);
        expect(await loadPhoto(1)).toBe(jpeg);
        expect(await loadPhoto(2)).toBeNull();
        await deletePhoto(1);
        expect(await loadPhoto(1)).toBeNull();
    });

    it.each([
        ['a string', 'data:image/png;base64,AAAA'],
        ['an object', { type: 'image/jpeg' }],
        ['an svg blob', new Blob(['<svg/>'], { type: 'image/svg+xml' })],
    ])('reads %s back as no photo', async (_, value) => {
        db.set('photo:u1', value);
        expect(await loadPhoto(1)).toBeNull();
    });
});
