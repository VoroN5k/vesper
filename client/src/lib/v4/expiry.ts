// When a self-destructing message disappears for this reader (plan 5b design §5).
// The payload `ttl` is the sender's signed-in-ciphertext choice, counted from delivery
// (scheduledAt for scheduled messages, else createdAt). The server's `expiresAt` may make
// it earlier, never later.
import type { Ttl } from './payload';

export interface ExpiryTimes {
    createdAt: string;
    scheduledAt?: string | null;
    expiresAt?: string | null;
}

/** Epoch ms after which the message is hidden, or null when it never expires. */
export function expiryDeadline(m: ExpiryTimes, ttl: Ttl | undefined): number | null {
    const candidates: number[] = [];
    if (ttl !== undefined) {
        // An unreadable delivery time counts as "long ago": hide rather than keep forever.
        const delivered = Date.parse(m.scheduledAt ?? m.createdAt);
        candidates.push(Number.isFinite(delivered) ? delivered + ttl * 1000 : 0);
    }
    if (m.expiresAt) {
        const server = Date.parse(m.expiresAt);
        if (Number.isFinite(server)) candidates.push(server);
    }
    return candidates.length ? Math.min(...candidates) : null;
}
