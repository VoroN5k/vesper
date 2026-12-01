import { describe, expect, it } from 'vitest';
import { mediaBox } from './mediaBox';

const BOX = { maxW: 260, maxH: 320, minSide: 120 };

describe('mediaBox', () => {
    it('scales a large landscape photo down to the max width, keeping its ratio', () => {
        expect(mediaBox({ width: 4000, height: 3000 }, BOX)).toEqual({ width: 260, height: 195 });
    });

    it('scales a tall photo down to the max height', () => {
        expect(mediaBox({ width: 1080, height: 1920 }, BOX)).toEqual({ width: 180, height: 320 });
    });

    it('keeps a mid-size image at its natural size (never upscales a normal image)', () => {
        expect(mediaBox({ width: 200, height: 150 }, BOX)).toEqual({ width: 200, height: 150 });
    });

    it('grows a tiny image to the minimum side so it is not a speck', () => {
        expect(mediaBox({ width: 32, height: 32 }, BOX)).toEqual({ width: 120, height: 120 });
    });

    it('grows a small image proportionally instead of cropping it to a square', () => {
        expect(mediaBox({ width: 120, height: 80 }, BOX)).toEqual({ width: 180, height: 120 });
    });

    it('gives an extreme panorama the minimum height instead of a hairline', () => {
        expect(mediaBox({ width: 5000, height: 200 }, BOX)).toEqual({ width: 260, height: 120 });
    });

    it('returns null for missing or hostile dimensions', () => {
        for (const meta of [undefined, {}, { width: 0, height: 100 }, { width: -5, height: 10 },
            { width: Number.NaN, height: 10 }, { width: Infinity, height: 10 }]) {
            expect(mediaBox(meta, BOX)).toBeNull();
        }
    });
});
