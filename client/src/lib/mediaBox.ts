/**
 * Display size of an image or video bubble from the dimensions stored in its (decrypted)
 * payload, so the bubble has its final shape before the media loads and every image gets a
 * consistent size: fit inside maxW × maxH keeping the ratio, never upscale a normal image,
 * and never go below minSide (tiny images and panoramas are cropped with object-cover).
 */

export interface MediaBoxLimits {
    maxW: number;
    maxH: number;
    minSide: number;
}

export interface MediaSize {
    width: number;
    height: number;
}

export const DEFAULT_MEDIA_BOX: MediaBoxLimits = { maxW: 260, maxH: 320, minSide: 120 };

function isDimension(n: unknown): n is number {
    return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

/** Null when the payload has no usable dimensions (they come from the sender: untrusted). */
export function mediaBox(
    meta: { width?: number; height?: number } | undefined,
    limits: MediaBoxLimits = DEFAULT_MEDIA_BOX,
): MediaSize | null {
    const w = meta?.width;
    const h = meta?.height;
    if (!isDimension(w) || !isDimension(h)) return null;

    const fit = Math.min(limits.maxW / w, limits.maxH / h, 1);
    let dw = w * fit;
    let dh = h * fit;

    // Too small on one side: grow proportionally first, so only what overflows the box is
    // cropped (a 120×80 image becomes 180×120, not a square cut from it).
    const shortSide = Math.min(dw, dh);
    if (shortSide < limits.minSide) {
        const grow = limits.minSide / shortSide;
        dw = Math.min(dw * grow, limits.maxW);
        dh = Math.min(dh * grow, limits.maxH);
    }

    return {
        width:  Math.round(Math.max(dw, limits.minSide)),
        height: Math.round(Math.max(dh, limits.minSide)),
    };
}
