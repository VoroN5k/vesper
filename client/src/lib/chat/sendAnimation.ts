// "Вечірня зоря" (spec §5.5): only messages the user sends from this device rise in with the star
// trail; everything else fades in. The optimistic bubble and the server echo share one React key,
// so the echo does not remount (and replay) the bubble.

import type { Message } from '@/src/types/conversation.types';

export type EntryAnimation = 'star' | 'fade';

export function messageKey(msg: Message, index: number): string {
    if (msg.clientMsgId) return `c-${msg.clientMsgId}`;
    if (msg._queueId?.startsWith('tmp-')) return `c-${msg._queueId.slice(4)}`;
    if (msg.id !== undefined) return `msg-${msg.id}`;
    return `idx-${index}`;
}

/** Pure: `played` holds the keys whose star already ran (ChatArea records them after commit). */
export function entryAnimation(msg: Message, currentUserId: number | string | undefined, played: ReadonlySet<string>): EntryAnimation {
    const own = String(msg.senderId) === String(currentUserId);
    if (own && msg._queueId && !played.has(messageKey(msg, 0))) return 'star';
    return 'fade';
}

// Keys whose star already ran in this tab. Module-level, so it also survives ChatArea remounts
// (e.g. crossing the 768 px breakpoint); it only ever holds this session's own sends.
const played = new Set<string>();

export const starPlayed: ReadonlySet<string> = played;

/** Records the messages sent from this device that are now on screen (called after commit). */
export function markStarPlayed(messages: readonly Message[]): void {
    messages.forEach((m, i) => { if (m._queueId) played.add(messageKey(m, i)); });
}
