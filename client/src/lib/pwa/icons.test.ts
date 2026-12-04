import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const pub = (p: string) => join(root, 'public', p.replace(/^\//, ''));
const text = (p: string) => readFileSync(join(root, p), 'utf8');

interface Icon { src: string; sizes: string; type: string; purpose: string }

describe('app icons', () => {
    const manifest = JSON.parse(text('public/manifest.json')) as {
        background_color: string; theme_color: string; icons: Icon[];
    };

    it('the manifest uses the night-violet colours', () => {
        expect(manifest.background_color).toBe('#17122a');
        expect(manifest.theme_color).toBe('#17122a');
    });

    it('the manifest lists any and maskable icons separately, and each exists', () => {
        const by = (src: string) => manifest.icons.find(i => i.src === src);
        expect(by('/icons/icon-192.png')?.purpose).toBe('any');
        expect(by('/icons/icon-512.png')?.purpose).toBe('any');
        expect(by('/icons/maskable-512.png')?.purpose).toBe('maskable');
        for (const icon of manifest.icons) {
            expect(icon.purpose).not.toMatch(/\s/);
            expect(existsSync(pub(icon.src)), icon.src).toBe(true);
        }
    });

    it('push notifications use the emblem icon and badge', () => {
        const sw = text('public/sw.js');
        expect(sw).toMatch(/icon:\s*'\/icons\/icon-192\.png'/);
        expect(sw).toMatch(/badge:\s*'\/icons\/badge-72\.png'/);
        expect(sw).toMatch(/CACHE_NAME = 'vesper-v2'/);
        const precache = /PRECACHE = \[([^\]]*)\]/.exec(sw)![1];
        for (const [, path] of precache.matchAll(/'(\/icons\/[^']+)'/g)) {
            expect(existsSync(pub(path)), path).toBe(true);
        }
    });

    it('the old root icons are gone', () => {
        expect(existsSync(pub('icon-192.png'))).toBe(false);
        expect(existsSync(pub('icon-72.png'))).toBe(false);
    });

    it('the layout links the 32 px favicon and the apple-touch icon', () => {
        const layout = text('src/app/layout.tsx');
        expect(layout).toMatch(/href="\/icons\/favicon-32\.png"\s+sizes="32x32"/);
        expect(layout).toContain('href="/icons/apple-touch-icon.png"');
    });
});
