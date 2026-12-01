// Typed plaintext inside a v4 message (format v1, docs/ARCHITECTURE.md "M2 formats").
// The sender may be hostile: decodePayload validates every field and copies only known
// keys into fresh objects. File names, types and keys travel here, not in clear columns.
import { unb64 } from './encoding';

/** Self-destruct delays a sender may choose, in seconds (deletion is done by the sender's client). */
export const TTLS = [30, 300, 3600, 86400, 604800] as const;
export type Ttl = typeof TTLS[number];

export interface FileMeta {
    width?: number;
    height?: number;
    /** Seconds, ≤ 3600. */
    duration?: number;
    /** ≤ 128 values 0..255. */
    waveform?: number[];
}

/** "Forwarded from <name>": the forwarder's claim, filled by its client, not verified (plan 5b §4.1). */
export interface Fwd { name: string }

export interface TextPayload { v: 1; t: 'text'; body: string; ttl?: Ttl; fwd?: Fwd }
export interface FilePayload {
    v: 1; t: 'file';
    /** Storage object path `<userId>/<name>`; signed URLs come from GET /files/signed. */
    path: string; name: string; mime: string; size: number;
    /** base64 of key(32) ‖ iv(12) for the encrypted blob. */
    key: string;
    meta?: FileMeta;
    ttl?: Ttl;
    fwd?: Fwd;
}
/** `id` is the database sticker id (cuid); the image comes from GET /stickers/:id. */
export interface StickerPayload { v: 1; t: 'sticker'; id: string; ttl?: Ttl; fwd?: Fwd }
export interface GifPayload { v: 1; t: 'gif'; id: string; ttl?: Ttl; fwd?: Fwd }
/**
 * A call record, sent by the caller's client after the call (Telegram-like "Outgoing call · 1:13").
 * `dur` (whole seconds) only for an answered call. Never self-destructs and is never forwarded.
 */
export const CALL_OUTCOMES = ['answered', 'missed', 'declined', 'busy'] as const;
export type CallOutcome = typeof CALL_OUTCOMES[number];
export interface CallPayload {
    v: 1; t: 'call'; kind: 'audio' | 'video'; outcome: CallOutcome; dur?: number;
    ttl?: never; fwd?: never;
}
export type V4Payload = TextPayload | FilePayload | StickerPayload | GifPayload | CallPayload;

export type PayloadError = 'malformed' | 'unsupported' | 'too_large';
export type DecodeResult = { ok: true; payload: V4Payload } | { ok: false; error: PayloadError };

/** The only place a GIF is loaded from; the payload carries just the id. */
export const GIF_URL = (id: string) => `https://media.giphy.com/media/${id}/giphy.gif`;

const MAX_PAYLOAD_BYTES = 65_536;
const MAX_BODY = 4096;
const MAX_NAME = 255;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_DIMENSION = 100_000;
const MAX_DURATION = 3600;
const MAX_WAVEFORM = 128;
const MAX_CALL_SECONDS = 86_400;
const MEDIA_KEY_LEN = 44;
const STORAGE_PATH = /^[0-9]{1,12}\/[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9]{1,10})?$/;
const GIF_ID = /^[A-Za-z0-9]{1,32}$/;
const STICKER_ID = /^[a-z0-9]{20,32}$/;
const MAX_FWD_NAME = 64;
const MIME = /^[a-z]+\/[a-z0-9.+-]{1,100}$/;
const ACTIVE_MIME = /^(text\/html|image\/svg\+xml|application\/xhtml\+xml|[a-z]+\/(x-)?javascript|text\/ecmascript)$/;
// C0 controls, DEL, LRM/RLM and the bidi embedding/override/isolate characters.
// eslint-disable-next-line no-control-regex -- matching control characters is the point
export const UNSAFE_NAME_CHARS = /[\u0000-\u001F\u007F‎‏‪-‮⁦-⁩]/;

class Reject extends Error {
    constructor(readonly code: PayloadError) { super(code); }
}

const malformed = (): never => { throw new Reject('malformed'); };
const tooLarge = (): never => { throw new Reject('too_large'); };

function isPlainObject(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function boundedString(v: unknown, max: number): string {
    if (typeof v !== 'string') malformed();
    if ((v as string).length > max) tooLarge();
    return v as string;
}

function ttlOf(o: Record<string, unknown>): { ttl?: Ttl } {
    if (o.ttl === undefined) return {};
    if (!(TTLS as readonly unknown[]).includes(o.ttl)) malformed();
    return { ttl: o.ttl as Ttl };
}

/** Text shown to users as a name: non-empty, bounded, no control or bidi-override characters. */
function displayName(v: unknown, max: number): string {
    if (typeof v !== 'string' || v.length === 0 || v.length > max || UNSAFE_NAME_CHARS.test(v)) malformed();
    return v as string;
}

/** Options every kind may carry: `ttl` and `fwd` (only its `name` is kept). */
function optionsOf(o: Record<string, unknown>): { ttl?: Ttl; fwd?: Fwd } {
    const out: { ttl?: Ttl; fwd?: Fwd } = ttlOf(o);
    if (o.fwd !== undefined) {
        if (!isPlainObject(o.fwd)) malformed();
        out.fwd = { name: displayName((o.fwd as Record<string, unknown>).name, MAX_FWD_NAME) };
    }
    return out;
}

function boundedNumber(v: unknown, max: number, integer: boolean): number {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) malformed();
    if (integer && !Number.isInteger(v)) malformed();
    return v as number;
}

/** Only the known keys, each type-checked; anything else is dropped. */
function parseMeta(v: unknown): FileMeta {
    if (!isPlainObject(v)) malformed();
    const m = v as Record<string, unknown>;
    const out: FileMeta = {};
    if (m.width !== undefined) out.width = boundedNumber(m.width, MAX_DIMENSION, true);
    if (m.height !== undefined) out.height = boundedNumber(m.height, MAX_DIMENSION, true);
    if (m.duration !== undefined) out.duration = boundedNumber(m.duration, MAX_DURATION, false);
    if (m.waveform !== undefined) {
        if (!Array.isArray(m.waveform) || m.waveform.length > MAX_WAVEFORM) malformed();
        out.waveform = (m.waveform as unknown[]).map((x) => boundedNumber(x, 255, true));
    }
    return out;
}

function parseFile(o: Record<string, unknown>): FilePayload {
    const path = typeof o.path === 'string' ? o.path : malformed();
    if (!STORAGE_PATH.test(path)) malformed();
    const name = boundedString(o.name, MAX_NAME);
    if (name.length === 0 || UNSAFE_NAME_CHARS.test(name)) malformed();
    const mime = typeof o.mime === 'string' ? o.mime : malformed();
    if (!MIME.test(mime) || ACTIVE_MIME.test(mime)) malformed();
    if (!Number.isSafeInteger(o.size) || (o.size as number) < 0) malformed();
    if ((o.size as number) > MAX_FILE_SIZE) tooLarge();
    const key = typeof o.key === 'string' ? o.key : malformed();
    if (unb64(key)?.length !== MEDIA_KEY_LEN) malformed();

    const out: FilePayload = { v: 1, t: 'file', path, name, mime, size: o.size as number, key };
    if (o.meta !== undefined) out.meta = parseMeta(o.meta);
    return { ...out, ...optionsOf(o) };
}

function parseCall(o: Record<string, unknown>): CallPayload {
    if (o.kind !== 'audio' && o.kind !== 'video') malformed();
    const outcome = (CALL_OUTCOMES as readonly unknown[]).includes(o.outcome) ? o.outcome as CallOutcome : malformed();
    const out: CallPayload = { v: 1, t: 'call', kind: o.kind as 'audio' | 'video', outcome };
    if (o.dur !== undefined) {
        if (outcome !== 'answered') malformed();
        out.dur = boundedNumber(o.dur, MAX_CALL_SECONDS, true);
    }
    // No ttl and no forwarded label: a call record is neither.
    return out;
}

function parse(o: Record<string, unknown>): V4Payload {
    if (o.v !== 1) throw new Reject('unsupported');
    switch (o.t) {
        case 'text':
            return { v: 1, t: 'text', body: boundedString(o.body, MAX_BODY), ...optionsOf(o) };
        case 'file':
            return parseFile(o);
        case 'sticker': {
            const id = typeof o.id === 'string' && STICKER_ID.test(o.id) ? o.id : malformed();
            return { v: 1, t: 'sticker', id, ...optionsOf(o) };
        }
        case 'gif': {
            const id = typeof o.id === 'string' && GIF_ID.test(o.id) ? o.id : malformed();
            return { v: 1, t: 'gif', id, ...optionsOf(o) };
        }
        case 'call':
            return parseCall(o);
        default:
            throw new Reject('unsupported');
    }
}

export function decodePayload(bytes: Uint8Array): DecodeResult {
    try {
        if (bytes.length > MAX_PAYLOAD_BYTES) tooLarge();
        let text: string;
        try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
            return malformed();
        }
        let value: unknown;
        try {
            value = JSON.parse(text);
        } catch {
            return malformed();
        }
        if (!isPlainObject(value)) malformed();
        return { ok: true, payload: parse(value as Record<string, unknown>) };
    } catch (e) {
        if (e instanceof Reject) return { ok: false, error: e.code };
        return { ok: false, error: 'malformed' };
    }
}

/** Serialises a payload; throws if it would not pass decodePayload. */
export function encodePayload(p: V4Payload): Uint8Array {
    const bytes = new TextEncoder().encode(JSON.stringify(p));
    const check = decodePayload(bytes);
    if (!check.ok) throw new Error(`invalid payload: ${check.error}`);
    return bytes;
}
