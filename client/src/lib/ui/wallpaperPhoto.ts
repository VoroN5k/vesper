// The wallpaper photo: chosen by the user, kept only on this device, per account.
// Never uploaded; shown from a blob: URL (CSP img-src already allows blob:).
import { idbDelete, idbGet, idbPut } from './photoDb';

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 2560;

export type PhotoCheck = 'ok' | 'type' | 'size';

export function checkPhoto(file: Blob): PhotoCheck {
    if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return 'type';
    if (file.size > PHOTO_MAX_BYTES) return 'size';
    return 'ok';
}

/** Size that fits `max` on the long side, never larger than the original, at least 1 px. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
    const k = Math.min(1, max / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

const key = (userId: number) => `photo:u${userId}`;

export const savePhoto = (userId: number, blob: Blob) => idbPut(key(userId), blob);
export const deletePhoto = (userId: number) => idbDelete(key(userId));

/** The stored photo, or null for anything that is not a JPEG blob we wrote. */
export async function loadPhoto(userId: number): Promise<Blob | null> {
    const value = await idbGet(key(userId));
    return value instanceof Blob && value.type === 'image/jpeg' ? value : null;
}
