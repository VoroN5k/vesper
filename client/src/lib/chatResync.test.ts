import { describe, expect, it } from 'vitest';
import type { Message } from '@/src/types/conversation.types';
import { applyResync, fetchChatResync, resyncStart } from './chatResync';

const T0 = '2026-11-30T10:00:00.000Z';

function msg(id: number, extra: Partial<Message> = {}): Message {
    return {
        id, conversationId: 7, senderId: 2, content: `c${id}`, createdAt: T0,
        deletedAt: null, editedAt: null, reactions: [], replyToId: null, isRead: false, ...extra,
    } as Message;
}

/** In-memory GET over a fixed list of messages and changes, recording the URLs asked. */
function fakeHttp(opts: {
    after?: Message[];
    changes?: Array<{ serverTime: string; messages: Message[]; deletedIds: number[] }>;
}) {
    const urls: string[] = [];
    let changesCall = 0;
    return {
        urls,
        get: async <T,>(url: string): Promise<{ data: T }> => {
            urls.push(url);
            const after = /\?after=(\d+)&take=(\d+)$/.exec(url);
            if (after) {
                const [from, take] = [Number(after[1]), Number(after[2])];
                const page = (opts.after ?? []).filter((m) => Number(m.id) > from).slice(0, take);
                return { data: { messages: page } as T };
            }
            if (url.includes('/messages/changes?since=')) {
                const page = opts.changes?.[changesCall++] ?? { serverTime: T0, messages: [], deletedIds: [] };
                return { data: page as T };
            }
            throw new Error(`unexpected ${url}`);
        },
    };
}

describe('resyncStart', () => {
    it('starts after the newest loaded message, with its server time as the changes cursor', () => {
        const start = resyncStart([msg(3, { createdAt: '2026-11-30T09:00:00.000Z' }), msg(5, { createdAt: T0 }), { ...msg(0), id: undefined } as Message]);
        expect(start).toEqual({ afterId: 5, changesSince: T0 });
    });

    it('has nothing to start from in an empty chat', () => {
        expect(resyncStart([])).toEqual({ afterId: 0, changesSince: '1970-01-01T00:00:00.000Z' });
    });
});

describe('fetchChatResync', () => {
    it('pages new messages after the cursor and the changes feed since the server time', async () => {
        const after = Array.from({ length: 150 }, (_, i) => msg(11 + i));
        const http = fakeHttp({
            after,
            changes: [{ serverTime: '2026-11-30T10:05:00.000Z', messages: [msg(4, { editedAt: '2026-11-30T10:01:00.000Z' })], deletedIds: [9] }],
        });
        const r = await fetchChatResync(http, 7, { afterId: 10, changesSince: T0 });
        expect(r.added.map((m) => m.id)).toEqual(after.map((m) => m.id));
        expect(r.changed.map((m) => m.id)).toEqual([4]);
        expect(r.deletedIds).toEqual([9]);
        // The next resync asks for changes from the server's clock, never the device's.
        expect(r.changesSince).toBe('2026-11-30T10:05:00.000Z');
        expect(http.urls[0]).toBe('/conversations/7/messages?after=10&take=100');
        expect(http.urls.at(-1)).toBe(`/conversations/7/messages/changes?since=${encodeURIComponent(T0)}&take=100`);
    });

    it('skips new messages when the list is not at the newest page (scroll loads them)', async () => {
        const http = fakeHttp({ after: [msg(11)] });
        const r = await fetchChatResync(http, 7, { afterId: null, changesSince: T0 });
        expect(r.added).toEqual([]);
        expect(http.urls.some((u) => u.includes('after='))).toBe(false);
    });

    it('ignores malformed server data', async () => {
        const http = {
            get: async <T,>(url: string): Promise<{ data: T }> =>
                ({ data: (url.includes('changes') ? { serverTime: 5, deletedIds: 'x' } : { messages: [{ id: 'x' }, null] }) as T }),
        };
        const r = await fetchChatResync(http, 7, { afterId: 1, changesSince: T0 });
        expect(r).toEqual({ added: [], changed: [], deletedIds: [], changesSince: T0 });
    });
});

describe('applyResync', () => {
    const expire = (m: Message): Message => ({ ...m, deletedAt: 'gone', content: '' });

    it('appends missed messages once, in id order', () => {
        const prev = [msg(1), msg(2)];
        const next = applyResync(prev, { added: [{ raw: msg(3), shown: msg(3) }, { raw: msg(2), shown: msg(2) }], changed: [], deletedIds: [] }, { me: 1, since: T0, expire });
        expect(next.map((m) => m.id)).toEqual([1, 2, 3]);
    });

    it('turns an own pending message into its missed echo', () => {
        const pending = { ...msg(0), id: undefined, senderId: 1, content: 'hi', _pendingCipher: 'v4:abc', _queueId: 'tmp-1' } as Message;
        const echo = msg(3, { senderId: 1, content: 'v4:abc' });
        const next = applyResync([msg(2), pending], { added: [{ raw: echo, shown: { ...echo, content: 'hi' } }], changed: [], deletedIds: [] }, { me: 1, since: T0, expire });
        expect(next.map((m) => [m.id, m.content, m._pendingCipher])).toEqual([[2, 'c2', undefined], [3, 'hi', undefined]]);
    });

    it('replaces edited messages in place and keeps their quote', () => {
        const quoted = msg(2, { replyTo: { id: 1, content: 'q', sender: { id: 2, nickname: 'bob' } } } as Partial<Message>);
        const edited = msg(2, { content: 'new', editedAt: '2026-11-30T10:01:00.000Z' });
        const next = applyResync([msg(1), quoted], { added: [], changed: [edited], deletedIds: [] }, { me: 1, since: T0, expire });
        expect(next[1].content).toBe('new');
        expect(next[1].replyTo?.content).toBe('q');
    });

    it('adds a scheduled message delivered during the gap, but not an edit of a message outside the list', () => {
        const delivered = msg(4, { scheduledAt: '2026-11-30T10:02:00.000Z' });
        const oldEdit = msg(1, { editedAt: '2026-11-30T10:03:00.000Z' });
        const next = applyResync([msg(5)], { added: [], changed: [delivered, oldEdit], deletedIds: [] }, { me: 1, since: T0, expire });
        expect(next.map((m) => m.id)).toEqual([4, 5]);
    });

    it('hides deleted messages', () => {
        const next = applyResync([msg(1), msg(2)], { added: [], changed: [], deletedIds: [2] }, { me: 1, since: T0, expire });
        expect(next[1]).toMatchObject({ id: 2, deletedAt: 'gone', content: '' });
    });

    it('returns the same list when nothing changed', () => {
        const prev = [msg(1)];
        expect(applyResync(prev, { added: [], changed: [], deletedIds: [] }, { me: 1, since: T0, expire })).toBe(prev);
    });
});
