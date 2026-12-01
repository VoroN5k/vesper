// Metadata that travels inside a file payload (payload.ts `meta`): image size, voice
// duration and a compact waveform. Kept small and bounded so the payload validates.
import type { FileMeta } from './v4/payload';

const MAX_WAVEFORM = 128;
const MAX_DURATION = 3600;
const MAX_DIMENSION = 100_000;

/** Recorder levels (0..1) → at most 128 integers 0..255, averaged per bucket. */
export function toWaveform(levels: readonly number[]): number[] {
    const clean = levels.map((v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0));
    if (clean.length === 0) return [];
    const buckets = Math.min(MAX_WAVEFORM, clean.length);
    const out: number[] = [];
    for (let i = 0; i < buckets; i++) {
        const from = Math.floor((i * clean.length) / buckets);
        const to = Math.max(from + 1, Math.floor(((i + 1) * clean.length) / buckets));
        const slice = clean.slice(from, to);
        out.push(Math.round((slice.reduce((a, b) => a + b, 0) / slice.length) * 255));
    }
    return out;
}

export function voiceMeta(duration: number, levels: readonly number[]): FileMeta {
    const d = Number.isFinite(duration) ? Math.min(MAX_DURATION, Math.max(0, duration)) : 0;
    return { duration: d, waveform: toWaveform(levels) };
}

/** Width and height of an image, or an empty meta when the browser cannot decode it. */
export async function imageMeta(file: Blob): Promise<FileMeta> {
    if (typeof createImageBitmap !== 'function') return {};
    try {
        const bmp = await createImageBitmap(file);
        const meta = { width: Math.min(MAX_DIMENSION, bmp.width), height: Math.min(MAX_DIMENSION, bmp.height) };
        bmp.close();
        return meta;
    } catch {
        return {};
    }
}

const AUDIO_EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3' };

/** File name for a recorded voice message; the MIME may carry codec parameters. */
export function voiceFileName(mime: string): string {
    return `voice.${AUDIO_EXT[mime.split(';')[0].trim()] ?? 'webm'}`;
}

const ACTIVE_MIME = /^(text\/html|image\/svg\+xml|application\/xhtml\+xml|[a-z]+\/(x-)?javascript|text\/ecmascript)$/;

/**
 * The payload MIME: lower-case type/subtype without parameters (payload.ts rejects `;`).
 * Active types (HTML, SVG, JS) are sent as plain downloads, never rendered.
 */
export function baseMime(mime: string, fallback = 'application/octet-stream'): string {
    const m = mime.split(';')[0].trim().toLowerCase();
    return /^[a-z]+\/[a-z0-9.+-]{1,100}$/.test(m) && !ACTIVE_MIME.test(m) ? m : fallback;
}
