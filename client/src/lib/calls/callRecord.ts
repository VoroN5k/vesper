import type { CallPayload } from '@/src/lib/v4/payload';

/** How an outgoing call ended, as the caller's client sees it. */
export type CallEnd = 'ended' | 'cancelled' | 'no-answer' | 'rejected' | 'busy';

const MAX_SECONDS = 86_400;

/**
 * The call record the caller sends into the chat when a call ends. A call counts as answered only
 * if the media connection came up (`connectedAt`); its length runs from then to `now`.
 */
export function callRecordFor(
    end: CallEnd, kind: 'audio' | 'video', connectedAt: number | null, now: number,
): CallPayload {
    const base = { v: 1, t: 'call', kind } as const;
    if (end === 'rejected') return { ...base, outcome: 'declined' };
    if (end === 'busy') return { ...base, outcome: 'busy' };
    if (connectedAt === null) return { ...base, outcome: 'missed' };
    const dur = Math.min(MAX_SECONDS, Math.max(0, Math.floor((now - connectedAt) / 1000)));
    return { ...base, outcome: 'answered', dur };
}
