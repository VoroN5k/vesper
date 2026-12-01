// Forwarding re-sends the decrypted payload as a new message (M2 design §7): without the
// self-destruct timer, with "Forwarded from <original sender>" (an existing label is kept).
import { UNSAFE_NAME_CHARS, type V4Payload } from './payload';

const UNSAFE_GLOBAL = new RegExp(UNSAFE_NAME_CHARS.source, 'gu');

const MAX_FWD_NAME = 64;

export function forwardPayload(p: V4Payload, originalSender: string): V4Payload {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropping ttl is the point
    const { ttl, ...rest } = p;
    const name = originalSender.replace(UNSAFE_GLOBAL, '').slice(0, MAX_FWD_NAME) || '?';
    return { ...rest, fwd: p.fwd ?? { name } } as V4Payload;
}
