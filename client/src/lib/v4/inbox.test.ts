import { describe, expect, it, vi } from 'vitest';
import { api, world, type SimDevice, type SimUser } from '../../test/v4world';
import type { SendPayload } from '../../test/fakeServer';
import { Inbox, type InboxEvent } from './inbox';
import { memoryInboxStore, type InboxStore } from './inboxStore';
import type { LockManagerLike } from './lock';
import { Messenger, type ConvRef, type ServerMessage } from './messenger';
import type { V4Payload } from './payload';
import { KeyRepair } from './repair';

const DM = 10;
const DM2 = 11;
const DM3 = 12;
const dm: ConvRef = { id: DM, type: 'DIRECT' };
const text = (body: string): V4Payload => ({ v: 1, t: 'text', body });

/** In-memory stand-in for navigator.locks shared by two "tabs". */
function sharedLocks(): LockManagerLike {
    const tails = new Map<string, Promise<unknown>>();
    return {
        request<T>(name: string, cb: () => Promise<T>): Promise<T> {
            const prev = tails.get(name) ?? Promise.resolve();
            const next = prev.then(cb, cb);
            tails.set(name, next.catch(() => undefined));
            return next;
        },
    };
}

interface TabOpts { store?: InboxStore; cache?: Map<string, V4Payload>; locks?: LockManagerLike; keepalive?: (url: string, body: unknown) => void }

function tab(u: SimUser, d: SimDevice, o: TabOpts = {}) {
    const store = o.store ?? memoryInboxStore(d.deviceId);
    const cache = o.cache ?? new Map<string, V4Payload>();
    const forget = vi.fn(async (id: number) => { for (const k of [...cache.keys()]) if (k.startsWith(`${id}:`)) cache.delete(k); });
    const m = new Messenger({
        v4: { wasm: api, ring: u.ring }, sessions: d.sessions, groups: d.groups, directory: d.directory, http: d.http,
        cache: {
            load: async (id, tag) => cache.get(`${id}:${tag}`) ?? null,
            save: async (id, tag, _p, p) => { cache.set(`${id}:${tag}`, p); },
        },
        me: { userId: u.userId, deviceId: d.deviceId }, sendLog: store, keepalive: o.keepalive,
    });
    const convs = new Map<number, ConvRef>([[DM, dm], [DM2, { id: DM2, type: 'DIRECT' }], [DM3, { id: DM3, type: 'DIRECT' }]]);
    const repair = new KeyRepair({ http: d.http, store, messenger: m, me: { userId: u.userId, deviceId: d.deviceId }, conversation: (id) => convs.get(id) ?? null, locks: o.locks });
    const inbox = new Inbox({ messenger: m, repair, store, http: d.http, me: { userId: u.userId, deviceId: d.deviceId }, locks: o.locks, forget });
    const events: InboxEvent[] = [];
    inbox.subscribe((e) => events.push(e));
    return { m, repair, store, inbox, events, cache, forget, d };
}

async function setup() {
    const w = world();
    const alice = await w.user(1);
    const bob = await w.user(2);
    const a1 = await w.device(alice);
    const b1 = await w.device(bob);
    for (const id of [DM, DM2, DM3]) w.conversation(id, 'DIRECT', [1, 2]);
    const A = tab(alice, a1);
    const B = tab(bob, b1);
    const send = async (body: string, conv: ConvRef = dm, from = A, extra: Record<string, unknown> = {}) =>
        w.srv.send(from.d.userId, { ...(await from.m.prepareSend(conv, text(body))), ...extra } as SendPayload) as unknown as ServerMessage;
    const last = (conv = DM) => w.srv.messages.filter((x) => x.conversationId === conv).at(-1)?.id;
    return { w, alice, bob, a1, b1, A, B, send, last };
}

const body = (e: InboxEvent) => (e.shown.ok && e.shown.payload.t === 'text' ? e.shown.payload.body : null);

describe('Inbox', () => {
    it('catch-up decrypts 250 offline messages in order and moves the cursor', async () => {
        const { B, b1, send, last } = await setup();
        await B.store.saveCursor(DM, { afterId: 0, changesSince: '2026-11-29T00:00:00.000Z' });
        for (let i = 0; i < 250; i++) await send(`m${i}`);
        const decrypt = vi.spyOn(b1.sessions, 'decryptDetailed');
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(B.events.map(body)).toEqual(Array.from({ length: 250 }, (_, i) => `m${i}`));
        expect(decrypt).toHaveBeenCalledTimes(250);              // one try each: never out of order
        expect((await B.store.loadCursor(DM))?.afterId).toBe(last());
    });

    it('no cursor starts from the newest page of 100', async () => {
        const { B, send, last } = await setup();
        for (let i = 0; i < 150; i++) await send(`m${i}`);
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(B.events).toHaveLength(100);
        expect(body(B.events[0])).toBe('m50');
        expect((await B.store.loadCursor(DM))?.afterId).toBe(last());
    });

    it('catch-up picks up a scheduled message below the cursor', async () => {
        const { w, B, send, last } = await setup();
        const scheduled = await send('later', dm, undefined, { scheduledAt: '2026-12-01T00:00:00.000Z' });
        await send('now');
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(B.events.map(body)).toEqual(['now']);
        w.srv.deliver(scheduled.id);
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(B.events.map(body)).toEqual(['now', 'later']);
    });

    it('catch-up applies an offline edit', async () => {
        const { w, A, B, send, last } = await setup();
        const sent = await send('v1');
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        w.srv.edit(1, await A.m.prepareEdit(dm, sent, text('v2')));
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(B.events.map((e) => [body(e), e.editSeq])).toEqual([['v1', 0], ['v2', 1]]);
    });

    it('deleted ids purge the cache', async () => {
        const { w, B, send, last } = await setup();
        const sent = await send('bye');
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        w.srv.remove(sent.id);
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(B.forget).toHaveBeenCalledWith(sent.id);
    });

    it('live push of an already processed message returns the cached result', async () => {
        const { B, b1, send, last } = await setup();
        const sent = await send('once');
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        const decrypt = vi.spyOn(b1.sessions, 'decryptDetailed');
        const e = await B.inbox.push(dm, sent);
        expect(body(e)).toBe('once');
        expect(decrypt).not.toHaveBeenCalled();
        expect(await B.inbox.result(sent.id, 0)).toMatchObject({ state: 'ok' });
    });

    it('a live push into a chat that was not caught up first catches up in order', async () => {
        const { B, send } = await setup();
        await B.store.saveCursor(DM, { afterId: 0, changesSince: '2026-11-29T00:00:00.000Z' });
        await send('gap1');
        await send('gap2');
        const live = await send('live');
        const e = await B.inbox.push(dm, live);
        expect(body(e)).toBe('live');
        expect(B.events.map(body)).toEqual(['gap1', 'gap2', 'live']);
    });

    it('two inboxes sharing locks and store process each message once', async () => {
        const { bob, b1, B, send, last } = await setup();
        const locks = sharedLocks();
        const store = memoryInboxStore(b1.deviceId);
        const cache = new Map<string, V4Payload>();
        const T1 = tab(bob, b1, { store, cache, locks });
        const T2 = tab(bob, b1, { store, cache, locks });
        for (let i = 0; i < 5; i++) await send(`m${i}`);
        const decrypt = vi.spyOn(b1.sessions, 'decryptDetailed');
        await Promise.all([T1.inbox.catchUp([{ ...dm, lastMessageId: last() }]), T2.inbox.catchUp([{ ...dm, lastMessageId: last() }])]);
        expect(decrypt).toHaveBeenCalledTimes(5);
        expect((await store.loadCursor(DM))?.afterId).toBe(last());
        void B;
    });

    it('no_key on another user\'s message emits waiting and creates one request', async () => {
        const { w, B, send, last } = await setup();
        const sent = await send('lost');
        w.srv.messages[0].envelopes = [{ deviceId: sent.envelopes![0].deviceId, ciphertext: 'AQAAAAAAAAAAAAAAAAAAAA==' }];
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(B.events.map((e) => e.state)).toEqual(['waiting']);
        expect(w.srv.keyRequests).toHaveLength(1);
    });

    it('own message with no_key emits failed without a request', async () => {
        const { w, A, send, last } = await setup();
        await send('mine');
        w.srv.messages[0].history.clear();
        await A.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        expect(A.events.map((e) => e.state)).toEqual(['failed']);
        expect(w.srv.keyRequests).toHaveLength(0);
    });

    it('concurrency limit of 2 conversations', async () => {
        const { B, b1, send, last } = await setup();
        for (const c of [DM, DM2, DM3]) await send('x', { id: c, type: 'DIRECT' });
        let active = 0;
        let max = 0;
        const get = b1.http.get.bind(b1.http);
        vi.spyOn(b1.http, 'get').mockImplementation(async (url: string) => {
            if (!url.includes('/messages')) return get(url);
            active++; max = Math.max(max, active);
            await new Promise((r) => setTimeout(r, 5));
            try { return await get(url); } finally { active--; }
        });
        await B.inbox.catchUp([DM, DM2, DM3].map((id) => ({ id, type: 'DIRECT' as const, lastMessageId: last(id) })));
        expect(max).toBe(2);
        expect(B.events).toHaveLength(3);
    });

    it('pagehide flushes queued history envelopes with keepalive', async () => {
        const { bob, b1, send, last } = await setup();
        const keepalive = vi.fn();
        const T = tab(bob, b1, { keepalive });
        await send('one');
        await T.inbox.catchUp([{ ...dm, lastMessageId: last() }]);   // flushes 'one' right away
        const two = await send('two');
        await T.inbox.push(dm, two);                                  // queued; the next flush is throttled
        expect(keepalive).not.toHaveBeenCalled();
        await T.m.flushAll({ keepalive: true });
        expect(keepalive).toHaveBeenCalledWith(`/conversations/${DM}/history-envelopes`,
            { items: [expect.objectContaining({ messageId: two.id, editSeq: 0 })] });
    });
});

describe('Inbox review fixes (plan 5c final review)', () => {
    it('waitFor starts a catch-up that has not run yet', async () => {
        const { B, send } = await setup();
        await B.store.saveCursor(DM, { afterId: 0, changesSince: '2026-11-29T00:00:00.000Z' });
        await send('queued');
        await B.inbox.waitFor(dm);
        expect(B.events.map(body)).toEqual(['queued']);
    });

    it('open reads an HTTP message under the chat lock and reports its state', async () => {
        const { B, send } = await setup();
        const sent = await send('via http');
        const e = await B.inbox.open(dm, sent);
        expect(e).toMatchObject({ state: 'ok' });
        expect(body(e)).toBe('via http');
    });

    it('after a disconnect, catch-up pages after the cursor even with a stale list', async () => {
        const { B, send, last } = await setup();
        await send('before');
        await B.inbox.catchUp([{ ...dm, lastMessageId: last() }]);
        const stale = last();
        B.inbox.disconnected();
        await send('missed while offline');
        await B.inbox.catchUp([{ ...dm, lastMessageId: stale }]);   // list not refetched
        expect(B.events.map(body)).toEqual(['before', 'missed while offline']);
    });

    it('a pending key request means the session is never reset for that message', async () => {
        const { w, B, b1, send } = await setup();
        const sent = await send('lost');
        w.srv.messages[0].envelopes = [{ deviceId: b1.deviceId, ciphertext: 'AQAAAAAAAAAAAAAAAAAAAA==' }];
        await B.store.saveRequest(sent.id, { status: 'pending', conversationId: DM, editSeq: 0, at: 1 });
        const reset = vi.spyOn(b1.sessions, 'markBroken');
        const e = await B.inbox.open(dm, { ...sent, envelopes: w.srv.messages[0].envelopes });
        expect(e.state).toBe('waiting');
        expect(reset).not.toHaveBeenCalled();
    });

    it('two inboxes settling the same answer open it once and both report ok', async () => {
        const { w, A, alice, bob, a1, b1, send } = await setup();
        // two-way session, then bob's side is wiped and alice sends a message he cannot open
        const B0 = tab(bob, b1);
        await B0.inbox.push(dm, await send('one'));
        const A0 = tab(alice, a1);
        await A0.inbox.push(dm, w.srv.send(2, await B0.m.prepareSend(dm, text('two')) as SendPayload) as unknown as ServerMessage);
        await b1.sessionStore.delete(`s:${b1.deviceId}:${a1.deviceId}`);
        const locks = sharedLocks();
        const store = memoryInboxStore(b1.deviceId);
        const cache = new Map<string, V4Payload>();
        const T1 = tab(bob, b1, { store, cache, locks });
        const T2 = tab(bob, b1, { store, cache, locks });
        const lost = await send('three');
        expect((await T1.inbox.push(dm, lost)).state).toBe('waiting');
        expect(await A.repair.answerIncoming()).toBe(1);
        const reset = vi.spyOn(b1.sessions, 'markBroken');
        const n1 = T1.events.length;
        const n2 = T2.events.length;
        await Promise.all([T1.inbox.settle(), T2.inbox.settle()]);
        const settled = [...T1.events.slice(n1), ...T2.events.slice(n2)].filter((e) => e.messageId === lost.id);
        expect(settled.length).toBeGreaterThan(0);
        expect(settled.map((e) => e.state)).toEqual(settled.map(() => 'ok'));
        expect(body(settled[0])).toBe('three');
        expect(reset).not.toHaveBeenCalled();
        expect(w.srv.keyRequests[0].attempts).toBe(1);
    });
});
