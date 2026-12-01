// Public channels are not end-to-end encrypted (M2 design §7): text is "p1:" + plain text,
// everything else (files, voice, stickers, GIFs) is "p2:" + the payload v1 JSON in clear
// (plan 5b §4.2). The UI says so with a badge.
import { decodePayload, encodePayload, type DecodeResult, type V4Payload } from './payload';

export const CHANNEL_PREFIX = 'p1:';
export const CHANNEL_PAYLOAD_PREFIX = 'p2:';
export const MAX_CHANNEL_TEXT = 4096;

export function encodeChannelText(text: string): string {
    if (text.length > MAX_CHANNEL_TEXT) throw new RangeError('channel text too long');
    return CHANNEL_PREFIX + text;
}

/** The text of a "p1:" message, or null for anything else. */
export function decodeChannelContent(content: string): string | null {
    return content.startsWith(CHANNEL_PREFIX) ? content.slice(CHANNEL_PREFIX.length) : null;
}

/** A non-text channel post: "p2:" + the validated payload JSON. */
export function encodeChannelPayload(p: V4Payload): string {
    return CHANNEL_PAYLOAD_PREFIX + new TextDecoder().decode(encodePayload(p));
}

/** The payload of a "p2:" post (validated like any v4 payload), or null for anything else. */
export function decodeChannelPayload(content: string): DecodeResult | null {
    if (!content.startsWith(CHANNEL_PAYLOAD_PREFIX)) return null;
    return decodePayload(new TextEncoder().encode(content.slice(CHANNEL_PAYLOAD_PREFIX.length)));
}
