// Chats a message can be forwarded to, with the label the user sees in the list.
import type { Conversation } from '@/src/types/conversation.types';

export interface ForwardTarget { conv: Conversation; label: string }

const isSaved = (c: Conversation, me: number) => c.type === 'DIRECT' && c.members.every((m) => m.userId === me);

/** Saved Messages included under `savedLabel`; channels where the user is a plain member are left out. */
export function forwardTargets(convs: Conversation[], me: number | undefined, savedLabel: string, query: string): ForwardTarget[] {
    const q = query.trim().toLowerCase();
    return convs
        .filter((c) => c.type !== 'CHANNEL' || c.members.find((m) => m.userId === me)?.role !== 'MEMBER')
        .map((c) => ({ conv: c, label: me !== undefined && isSaved(c, me) ? savedLabel : (c.name ?? '?') }))
        .filter((t) => !q || t.label.toLowerCase().includes(q));
}
