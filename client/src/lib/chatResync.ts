// Codex QA #1: the open chat loads its messages once. After the socket reconnects, it fetches
// what it missed while offline (new messages, edits, scheduled deliveries, deletions) and
// merges it into the list. The background inbox has already decrypted and cached them; this
// only brings the visible list up to date. Cursors are server times, never the device clock.
import type { Message } from '@/src/types/conversation.types';
import { asChanges, asMessages, changedAt, EPOCH } from './v4/inbox';

const PAGE = 100;
/** A chat that missed more than this reloads the rest on scroll or reopen. */
const MAX_PAGES = 10;

export interface ResyncFrom {
    /** Newest loaded message id; null when the list is not at the newest page. */
    afterId: number | null;
    /** Server time from which edits, scheduled deliveries and deletions are asked. */
    changesSince: string;
}

export interface ResyncResult {
    added: Message[];
    changed: Message[];
    deletedIds: number[];
    /** The server time to ask from next time. */
    changesSince: string;
}

type Get = { get<T = unknown>(url: string): Promise<{ data: T }> };

/**
 * Where a resync of a freshly loaded list starts: after its newest message. That message's
 * createdAt (server clock) is at or before the load, so no change after the load is missed;
 * earlier changes come again and are applied again, which is harmless.
 */
export function resyncStart(list: Message[]): { afterId: number; changesSince: string } {
    let newest: Message | undefined;
    for (const m of list) {
        if (typeof m.id === 'number' && (!newest || m.id > (newest.id as number))) newest = m;
    }
    if (!newest) return { afterId: 0, changesSince: EPOCH };
    const at = typeof newest.createdAt === 'string' ? newest.createdAt : new Date(newest.createdAt).toISOString();
    return { afterId: newest.id as number, changesSince: at };
}

export async function fetchChatResync(http: Get, conversationId: number, from: ResyncFrom): Promise<ResyncResult> {
    const base = `/conversations/${conversationId}/messages`;
    const added: Message[] = [];
    if (from.afterId !== null) {
        let afterId = from.afterId;
        for (let i = 0; i < MAX_PAGES; i++) {
            const page = asMessages((await http.get<unknown>(`${base}?after=${afterId}&take=${PAGE}`)).data);
            for (const m of page) {
                added.push(m as unknown as Message);
                afterId = Math.max(afterId, m.id);
            }
            if (page.length < PAGE) break;
        }
    }
    const changed: Message[] = [];
    const deletedIds: number[] = [];
    let since = from.changesSince;
    for (let i = 0; i < MAX_PAGES; i++) {
        const ch = asChanges((await http.get<unknown>(`${base}/changes?since=${encodeURIComponent(since)}&take=${PAGE}`)).data);
        if (!ch) break;
        changed.push(...(ch.messages as unknown as Message[]));
        deletedIds.push(...ch.deletedIds);
        const full = ch.messages.length === PAGE;
        since = full ? changedAt(ch.messages[PAGE - 1]) ?? ch.serverTime : ch.serverTime;
        if (!full) break;
    }
    return { added, changed, deletedIds, changesSince: since };
}

export interface ResyncShown {
    /** Missed new messages: as the server sent them (to match own pending ciphertext) and as shown. */
    added: Array<{ raw: Message; shown: Message }>;
    /** Edited messages and scheduled deliveries, as shown. */
    changed: Message[];
    deletedIds: number[];
}

/** Merges a resync into the shown list. Returns `prev` itself when nothing changed. */
export function applyResync(
    prev: Message[],
    r: ResyncShown,
    opts: { me: number | string | undefined; since: string; expire: (m: Message) => Message },
): Message[] {
    if (!r.added.length && !r.changed.length && !r.deletedIds.length) return prev;
    let next = [...prev];
    const has = (id: unknown) => next.some((m) => m.id === id);

    for (const { raw, shown } of r.added) {
        if (has(shown.id)) continue;
        const own = String(raw.senderId) === String(opts.me);
        const pending = own ? next.findIndex((m) => !m.id && m._pendingCipher === raw.content) : -1;
        if (pending !== -1) next.splice(pending, 1);
        next.push({ ...shown, isPending: false, _queueId: undefined, _pendingCipher: undefined });
    }

    for (const c of r.changed) {
        const i = next.findIndex((m) => m.id === c.id);
        if (i !== -1) {
            next[i] = { ...c, replyTo: next[i].replyTo ?? c.replyTo };
            continue;
        }
        // Not in the list: show it only when it became visible during the gap (a scheduled
        // delivery); an edit of a message outside the loaded window stays out.
        if (c.scheduledAt && c.scheduledAt > opts.since) next.push(c);
    }

    if (r.deletedIds.length) {
        const gone = new Set(r.deletedIds);
        next = next.map((m) => (typeof m.id === 'number' && gone.has(m.id) && !m.deletedAt ? opts.expire(m) : m));
    }

    const withId = next.filter((m) => m.id !== undefined).sort((a, b) => Number(a.id) - Number(b.id));
    const withoutId = next.filter((m) => m.id === undefined);
    return [...withId, ...withoutId];
}
