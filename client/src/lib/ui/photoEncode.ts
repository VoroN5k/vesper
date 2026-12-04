import { PHOTO_MAX_SIDE, fitWithin } from './wallpaperPhoto';

/**
 * Decodes an image and re-encodes it as a JPEG of at most PHOTO_MAX_SIDE on the long side.
 * Re-encoding drops all metadata (EXIF location included) and bounds the stored size.
 * Throws if the browser cannot decode the file as an image.
 */
export async function encodePhoto(file: Blob): Promise<Blob> {
    const bitmap = await createImageBitmap(file);
    try {
        const { w, h } = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_SIDE);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(bitmap, 0, 0, w, h);
        return await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.88));
    } finally {
        bitmap.close();
    }
}
