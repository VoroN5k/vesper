import { describe, expect, it, vi } from 'vitest';
import { api, world, type SimDevice, type SimUser } from '../../test/v4world';
import type { SendPayload } from '../../test/fakeServer';
import { Messenger, NoRecipientDevices, type ServerMessage } from './messenger';
import { UserIdentityChangedError } from './directory';
import { b64 } from './encoding';
import type { V4Payload } from './payload';
import { memoryInboxStore, type InboxStore } from './inboxStore';

const DM = 10;
const GROUP = 20;
const SAVED = 30;
const text = (body: string): V4Payload => ({ v: 1, t: 'text', body });

function messengerFor(u: SimUser, d: SimDevice, now = () => 0, sendLog: InboxStore = memoryInboxStore(d.deviceId)) {
    const cache = new Map<string, V4Payload>();
    const m = new Messenger({
        sendLog,
        v4: { wasm: api, ring: u.ring }, sessions: d.sessions, groups: d.groups, directory: d.directory, http: d.http,
        cache: {
            load: async (id, tag) => cache.get(`${id}:${tag}`) ?? null,
            save: async (id, tag, _preview, p) => { cache.set(`${id}:${tag}`, p); },
        },
        me: { userId: u.userId, deviceId: d.deviceId }, now,
    });
    return { m, cache, sendLog };
}

async function setup() {
    const w = world();
    const alice = await w.user(1);
    const bob = await w.user(2);
    const carol = await w.user(3);
    const a1 = await w.device(alice);
    const a2 = await w.device(alice);
    const b1 = await w.device(bob);
    const c1 = await w.device(carol);
    w.conversation(DM, 'DIRECT', [1, 2]);
    w.conversation(GROUP, 'GROUP', [1, 2, 3]);
    w.conversation(SAVED, 'DIRECT', [1]);
    const A1 = messengerFor(alice, a1);
    const A2 = messengerFor(alice, a2);
    const B1 = messengerFor(bob, b1);
    const C1 = messengerFor(carol, c1);
    /** alice (device a1) sends; returns the broadcast message (sender's history envelope attached). */
    const send = async (conv: { id: number; type: 'DIRECT' | 'GROUP' }, body: string, from = A1, sender = 1) =>
        w.srv.send(sender, await from.m.prepareSend(conv, text(body)) as SendPayload) as unknown as ServerMessage;
    const fetched = async (who: SimDevice, conv: number) =>
        (await who.http.get<{ messages: ServerMessage[] }>(`/conversations/${conv}/messages`)).data.messages;
    return { w, alice, bob, a1, a2, b1, c1, A1, A2, B1, C1, send, fetched };
}

const dm = { id: DM, type: 'DIRECT' as const };
const group = { id: GROUP, type: 'GROUP' as const };

describe('Messenger', () => {
    it('DM: bob reads on his device; alice\'s second device reads via history', async () => {
        const { b1, a2, B1, A2, send, fetched } = await setup();
        const sent = await send(dm, 'hi bob');
        expect(sent.envelopes!.map((e) => e.deviceId)).toEqual([b1.deviceId]); // own other device gets no DR envelope
        expect(await B1.m.show(dm, sent, 'socket')).toEqual({ ok: true, payload: text('hi bob') });
        const forA2 = (await fetched(a2, DM))[0];
        expect(await A2.m.show(dm, forA2, 'http')).toEqual({ ok: true, payload: text('hi bob') });
    });

    it('reading order: the device envelope first; after a cache wipe the history envelope opens it', async () => {
        const { b1, B1, send, fetched } = await setup();
        await send(dm, 'one');
        const first = (await fetched(b1, DM))[0];
        expect(await B1.m.show(dm, first, 'http')).toMatchObject({ ok: true });
        await B1.m.flushHistory(DM);
        B1.cache.clear();
        const again = (await fetched(b1, DM))[0];
        expect(again.historyEnvelope).toBeTruthy();
        const spy = vi.spyOn(b1.sessions, 'decryptDetailed');
        expect(await B1.m.show(dm, again, 'http')).toEqual({ ok: true, payload: text('one') });
        expect(spy).toHaveBeenCalledTimes(1); // tried the (consumed) device key, then fell back
    });

    it('bob writes his history envelope once, batched', async () => {
        const { w, b1, B1, send, fetched } = await setup();
        await send(dm, 'one');
        await send(dm, 'two');
        for (const msg of await fetched(b1, DM)) await B1.m.show(dm, msg, 'http');
        await B1.m.flushHistory(DM);
        await B1.m.flushHistory(DM);
        const posts = w.srv.calls.filter((c) => c.method === 'POST' && c.url === `/conversations/${DM}/history-envelopes`);
        expect(posts).toHaveLength(1);
        expect((posts[0].body as { items: unknown[] }).items).toHaveLength(2);
        expect(w.srv.messages.every((m) => m.history.has(2))).toBe(true);
    });

    it('socket onMessage from another user never feeds their history envelope to us', async () => {
        const { bob, B1, A1, w } = await setup();
        // bob sends; alice (a1) gets the broadcast that carries bob's history envelope
        const sent = w.srv.send(2, await B1.m.prepareSend(dm, text('from bob')) as SendPayload) as unknown as ServerMessage;
        // a hostile server strips alice's envelope: only bob's history envelope is attached
        const forged = { ...sent, envelopes: [] };
        expect(await A1.m.show(dm, forged, 'socket')).toEqual({ ok: false, reason: 'no_key' });
        void bob;
    });

    it('group: carol reads alice\'s message; a forged sender mapping is no_key', async () => {
        const { C1, B1, send } = await setup();
        const sent = await send(group, 'hello group');
        expect(await C1.m.show(group, sent, 'socket')).toEqual({ ok: true, payload: text('hello group') });
        // the server claims alice's device belongs to bob
        const forged = { ...sent, senderId: 2 };
        expect(await B1.m.show(group, forged, 'socket')).toMatchObject({ ok: false });
    });

    it('edit: new editSeq, recipients re-read the new version', async () => {
        const { w, B1, A1, send } = await setup();
        const sent = await send(dm, 'v1');
        expect(await B1.m.show(dm, sent, 'socket')).toMatchObject({ ok: true });
        const edit = await A1.m.prepareEdit(dm, sent, text('v2'));
        expect(edit.editSeq).toBe(1);
        const edited = w.srv.edit(1, edit) as unknown as ServerMessage;
        expect(await B1.m.show(dm, edited, 'socket')).toEqual({ ok: true, payload: text('v2') });
    });

    it('a DM to a peer without devices is refused', async () => {
        const { w, A1 } = await setup();
        await w.user(9);
        w.conversation(40, 'DIRECT', [1, 9]);
        await expect(A1.m.prepareSend({ id: 40, type: 'DIRECT' }, text('x'))).rejects.toBeInstanceOf(NoRecipientDevices);
    });

    it('saved messages carry no envelopes and read back via history', async () => {
        const { A1, A2, a2, w, fetched } = await setup();
        const saved = { id: SAVED, type: 'DIRECT' as const };
        const p = await A1.m.prepareSend(saved, text('note to self'));
        expect(p.envelopes).toEqual([]);
        w.srv.send(1, p as SendPayload);
        expect(await A2.m.show(saved, (await fetched(a2, SAVED))[0], 'http')).toEqual({ ok: true, payload: text('note to self') });
    });

    // Review fix (Important): the payload cache is bound to the message, not only to its id.
    it('a cached payload is not shown for a message moved to another chat or sender', async () => {
        const { B1, send } = await setup();
        const sent = await send(dm, 'secret for bob');
        expect(await B1.m.show(dm, sent, 'socket')).toMatchObject({ ok: true });
        const moved = { ...sent, conversationId: GROUP, envelopes: [], groupKeyMessage: null };
        expect(await B1.m.show(group, moved, 'http')).toMatchObject({ ok: false });
        expect(await B1.m.show(dm, { ...sent, senderId: 3 }, 'http')).toMatchObject({ ok: false });
        expect(await B1.m.show(dm, sent, 'http')).toEqual({ ok: true, payload: text('secret for bob') }); // the real one still hits
    });

    // Review fix (Important): one stale item must not throw away the rest of the batch.
    it('an edited message in a history batch does not drop the others', async () => {
        const { w, b1, B1, send, fetched } = await setup();
        await send(dm, 'one');
        await send(dm, 'two');
        for (const msg of await fetched(b1, DM)) await B1.m.show(dm, msg, 'http');
        w.srv.messages[0].editSeq = 1;                    // edited meanwhile: its queued envelope is stale
        await B1.m.flushHistory(DM);
        expect(w.srv.messages[1].history.has(2)).toBe(true);
        expect(w.srv.messages[0].history.has(2)).toBe(false);
    });

    it('non-v4 content is not_v4', async () => {
        const { B1 } = await setup();
        const msg: ServerMessage = { id: 99, conversationId: DM, senderId: 1, senderDeviceId: 1, clientMsgId: null, editSeq: 0, content: 'p1:hi' };
        expect(await B1.m.show(dm, msg, 'http')).toEqual({ ok: false, reason: 'not_v4' });
    });
});

describe('Messenger repair (plan 5c)', () => {
    const view = (w: ReturnType<typeof world>, id: number, forUser: number) => {
        const m = w.srv.messages.find((x) => x.id === id)!;
        return {
            id: m.id, conversationId: m.conversationId, senderId: m.senderId, senderDeviceId: m.senderDeviceId,
            clientMsgId: m.clientMsgId, editSeq: m.editSeq, content: m.content, envelopes: m.envelopes,
            groupKeyMessage: m.groupKeyMessage, historyEnvelope: m.history.get(forUser) ?? null,
        } as ServerMessage;
    };

    /** alice and bob have a two-way session; bob then loses his side; alice's next DM fails for him. */
    async function brokenDm() {
        const ctx = await setup();
        const { w, b1, B1, A1, send } = ctx;
        expect(await B1.m.show(dm, await send(dm, 'one'), 'socket')).toMatchObject({ ok: true });
        const reply = w.srv.send(2, await B1.m.prepareSend(dm, text('two')) as SendPayload) as unknown as ServerMessage;
        expect(await A1.m.show(dm, reply, 'socket')).toMatchObject({ ok: true });
        await b1.sessionStore.delete(`s:${b1.deviceId}:${ctx.a1.deviceId}`);
        const lost = await send(dm, 'three');
        return { ...ctx, lost };
    }

    it('logs DM recipients that got an envelope', async () => {
        const { A1, b1, send } = await setup();
        const sent = await send(dm, 'hi');
        expect(await A1.sendLog.loadSend(sent.clientMsgId!, 0)).toMatchObject({ conversationId: DM, devices: [b1.deviceId] });
    });

    it('logs group distributedTo', async () => {
        const { A1, b1, c1, send } = await setup();
        const sent = await send(group, 'hi all');
        const entry = await A1.sendLog.loadSend(sent.clientMsgId!, 0);
        expect(entry?.devices.sort()).toEqual([b1.deviceId, c1.deviceId].sort());
    });

    it('send succeeds when the send log throws', async () => {
        const { alice, a1 } = await setup();
        const broken = memoryInboxStore(a1.deviceId);
        broken.logSend = async () => { throw new Error('quota'); };
        const A = messengerFor(alice, a1, () => 0, broken);
        await expect(A.m.prepareSend(dm, text('still sent'))).resolves.toMatchObject({ conversationId: DM });
    });

    it('resets the session on no_key when an envelope was present', async () => {
        const { B1, b1, a1, lost } = await brokenDm();
        const spy = vi.spyOn(b1.sessions, 'markBroken');
        expect(await B1.m.show(dm, lost, 'socket')).toMatchObject({ ok: false, reason: 'no_key', hadEnvelope: true });
        expect(spy).toHaveBeenCalledWith(a1.deviceId);
    });

    it('no reset and no request when the history envelope opens', async () => {
        const { b1, B1, send, fetched } = await setup();
        await send(dm, 'one');
        expect(await B1.m.show(dm, (await fetched(b1, DM))[0], 'http')).toMatchObject({ ok: true });
        await B1.m.flushHistory(DM);
        B1.cache.clear();
        const spy = vi.spyOn(b1.sessions, 'markBroken');
        expect(await B1.m.show(dm, (await fetched(b1, DM))[0], 'http')).toEqual({ ok: true, payload: text('one') });
        expect(spy).not.toHaveBeenCalled();
    });

    it('rewrapFor returns an envelope that opens on a requester without a session', async () => {
        const { w, A1, B1, b1, lost } = await brokenDm();
        expect(await B1.m.show(dm, lost, 'socket')).toMatchObject({ ok: false });
        const env = await A1.m.rewrapFor(view(w, lost.id, 1), b1.deviceId);
        expect(env).toEqual(expect.any(String));
        const repaired = { ...lost, envelopes: [{ deviceId: b1.deviceId, ciphertext: env! }] };
        expect(await B1.m.show(dm, repaired, 'http', { adoptInit: true })).toEqual({ ok: true, payload: text('three') });
    });

    it('refuses a device that is not in the send log', async () => {
        const { w, A1, c1, send } = await setup();
        const sent = await send(dm, 'for bob only');
        expect(await A1.m.rewrapFor(view(w, sent.id, 1), c1.deviceId)).toBeNull();
    });

    it('refuses a message from another device or user', async () => {
        const { w, A2, B1, b1, a1, send } = await setup();
        const sent = await send(dm, 'from a1');
        expect(await A2.m.rewrapFor(view(w, sent.id, 1), b1.deviceId)).toBeNull();
        expect(await B1.m.rewrapFor(view(w, sent.id, 2), a1.deviceId)).toBeNull();
    });

    it('refuses when the history envelope is bound to other content', async () => {
        const { w, A1, b1, send } = await setup();
        const one = await send(dm, 'one');
        const two = await send(dm, 'two');
        const swapped = { ...view(w, one.id, 1), content: view(w, two.id, 1).content };
        expect(await A1.m.rewrapFor(swapped, b1.deviceId)).toBeNull();
    });

    it('reads a group repair envelope', async () => {
        const { w, A1, C1, c1, send } = await setup();
        const sent = await send(group, 'group hello');
        for (const k of [...w.srv.groupKeys.keys()]) if (k.endsWith(`:${c1.deviceId}`)) w.srv.groupKeys.delete(k);
        expect(await C1.m.show(group, sent, 'socket')).toMatchObject({ ok: false, reason: 'no_key' });
        const env = await A1.m.rewrapFor(view(w, sent.id, 1), c1.deviceId);
        expect(env).toEqual(expect.any(String));
        const repaired = { ...sent, envelopes: [{ deviceId: c1.deviceId, ciphertext: env! }] };
        expect(await C1.m.show(group, repaired, 'http', { adoptInit: true })).toEqual({ ok: true, payload: text('group hello') });
    });

    it('edit from this device logs under the new editSeq and carries senderDeviceId', async () => {
        const { A1, a1, b1, send } = await setup();
        const sent = await send(dm, 'v1');
        const edit = await A1.m.prepareEdit(dm, sent, text('v2'));
        expect(edit.senderDeviceId).toBe(a1.deviceId);
        expect(await A1.sendLog.loadSend(sent.clientMsgId!, 1)).toMatchObject({ devices: [b1.deviceId] });
    });
});

describe('Messenger review fixes (plan 5c final review)', () => {
    const view = (w: ReturnType<typeof world>, id: number, forUser: number) => {
        const m = w.srv.messages.find((x) => x.id === id)!;
        return {
            id: m.id, conversationId: m.conversationId, senderId: m.senderId, senderDeviceId: m.senderDeviceId,
            clientMsgId: m.clientMsgId, editSeq: m.editSeq, content: m.content, envelopes: m.envelopes,
            groupKeyMessage: m.groupKeyMessage, historyEnvelope: m.history.get(forUser) ?? null,
        } as ServerMessage;
    };

    it('no reset when the envelope was rejected by the lower-id rule or is a re-read', async () => {
        const { B1, b1, send } = await setup();
        const sent = await send(dm, 'x');
        const reset = vi.spyOn(b1.sessions, 'markBroken');
        for (const fail of ['rejected', 'seen', 'identity', 'malformed'] as const) {
            vi.spyOn(b1.sessions, 'decryptDetailed').mockResolvedValueOnce({ fail });
            expect(await B1.m.show(dm, sent, 'socket')).toMatchObject({ ok: false, reason: 'no_key' });
        }
        expect(reset).not.toHaveBeenCalled();
    });

    it('no reset when another reader decrypted the message meanwhile', async () => {
        const { B1, b1, send } = await setup();
        const sent = await send(dm, 'raced');
        const real = await B1.m.show(dm, sent, 'socket');                 // the winner caches it
        expect(real).toMatchObject({ ok: true });
        const reset = vi.spyOn(b1.sessions, 'markBroken');
        const load = vi.spyOn(B1.cache, 'get').mockReturnValueOnce(undefined);   // first cache look misses (race)
        vi.spyOn(b1.sessions, 'decryptDetailed').mockResolvedValueOnce({ fail: 'failed' });
        expect(await B1.m.show(dm, sent, 'socket')).toEqual({ ok: true, payload: text('raced') });
        expect(reset).not.toHaveBeenCalled();
        load.mockRestore();
    });

    it('noReset skips the reset even for a failed session', async () => {
        const { B1, b1, send } = await setup();
        const sent = await send(dm, 'y');
        const reset = vi.spyOn(b1.sessions, 'markBroken');
        vi.spyOn(b1.sessions, 'decryptDetailed').mockResolvedValueOnce({ fail: 'failed' });
        expect(await B1.m.show(dm, sent, 'socket', { noReset: true })).toMatchObject({ ok: false, hadEnvelope: true });
        expect(reset).not.toHaveBeenCalled();
    });

    it('rewrapFor refuses send-log entries older than 7 days', async () => {
        const { w, alice, a1, b1 } = await setup();
        const clock = { t: 0 };
        const A = messengerFor(alice, a1, () => clock.t);
        const sent = w.srv.send(1, await A.m.prepareSend(dm, text('old')) as SendPayload) as unknown as ServerMessage;
        clock.t = 8 * 24 * 3600 * 1000;
        expect(await A.m.rewrapFor(view(w, sent.id, 1), b1.deviceId)).toBeNull();
    });

    it('rewrapFor throws (not refuses) when the requester bundle cannot be fetched', async () => {
        const { w, A1, b1, send } = await setup();
        const sent = await send(dm, 'z');
        w.srv.devices.delete(b1.deviceId);
        await expect(A1.m.rewrapFor(view(w, sent.id, 1), b1.deviceId)).rejects.toThrow();
    });

    it('rewrapFor refuses when the requester identity changed', async () => {
        const { w, A1, b1, send } = await setup();
        const sent = await send(dm, 'pinned');                            // A1 pins b1 here
        const other = w.srv.devices.get(A1.m.deviceId)!.bundle;           // any other valid bundle
        w.srv.devices.set(b1.deviceId, { userId: 2, bundle: other });
        expect(await A1.m.rewrapFor(view(w, sent.id, 1), b1.deviceId)).toBeNull();
    });
});

describe('Messenger history flush (plan 5c review, I6)', () => {
    it('flushAll without keepalive posts through http and keeps items when the post fails', async () => {
        const { alice, bob, a1, b1, w } = await setup();
        const keepalive = vi.fn();
        const B = { m: new Messenger({
            v4: { wasm: api, ring: bob.ring }, sessions: b1.sessions, groups: b1.groups, directory: b1.directory, http: b1.http,
            cache: { load: async () => null, save: async () => undefined }, me: { userId: 2, deviceId: b1.deviceId }, keepalive,
        }) };
        const A = messengerFor(alice, a1);
        const sent = w.srv.send(1, await A.m.prepareSend(dm, text('keep me')) as SendPayload) as unknown as ServerMessage;
        expect(await B.m.show(dm, sent, 'socket')).toMatchObject({ ok: true });
        const post = vi.spyOn(b1.http, 'post').mockRejectedValueOnce(Object.assign(new Error('down'), { response: { status: 503 } }));
        await B.m.flushAll();
        expect(keepalive).not.toHaveBeenCalled();
        expect(w.srv.messages[0].history.has(2)).toBe(false);
        post.mockRestore();
        await B.m.flushAll();
        expect(w.srv.messages[0].history.has(2)).toBe(true);
    });

    it('flushAll({ keepalive: true }) hands the batch to keepalive', async () => {
        const { alice, bob, a1, b1, w } = await setup();
        const keepalive = vi.fn();
        const B = new Messenger({
            v4: { wasm: api, ring: bob.ring }, sessions: b1.sessions, groups: b1.groups, directory: b1.directory, http: b1.http,
            cache: { load: async () => null, save: async () => undefined }, me: { userId: 2, deviceId: b1.deviceId }, keepalive,
        });
        const A = messengerFor(alice, a1);
        const sent = w.srv.send(1, await A.m.prepareSend(dm, text('on close')) as SendPayload) as unknown as ServerMessage;
        await B.show(dm, sent, 'socket');
        await B.flushAll({ keepalive: true });
        expect(keepalive).toHaveBeenCalledWith(`/conversations/${DM}/history-envelopes`, { items: [expect.objectContaining({ messageId: sent.id })] });
    });
});

// QA S1: a device registered with only bob's password carries another identity key.
describe('Messenger: rogue devices (QA S1)', () => {
    it('a message from a rogue device of bob does not open for alice', async () => {
        const { w, A1 } = await setup();
        const rogueBob = await w.user(2);                 // same account id, attacker's own identity key
        const r1 = await w.device(rogueBob);
        const R = messengerFor(rogueBob, r1);
        const sent = w.srv.send(2, await R.m.prepareSend(dm, text('pay me')) as SendPayload) as unknown as ServerMessage;
        const shown = await A1.m.show(dm, sent, 'socket');
        expect(shown.ok).toBe(false);
    });

    it('alice never encrypts to a rogue device of bob', async () => {
        const { w, b1, send } = await setup();
        const rogueBob = await w.user(2);
        const r1 = await w.device(rogueBob);
        const sent = await send(dm, 'secret');
        expect(sent.envelopes!.map((e) => e.deviceId)).toEqual([b1.deviceId]);
        expect(sent.envelopes!.map((e) => e.deviceId)).not.toContain(r1.deviceId);
    });
});

describe('Messenger: changed identities (QA S1)', () => {
    /** The server now reports another identity for `userId`; only a device of that identity remains. */
    async function swapIdentity(w: Awaited<ReturnType<typeof setup>>['w'], userId: number, drop: number[]) {
        const impostor = await w.user(userId);
        await w.device(impostor);
        for (const id of drop) w.srv.devices.delete(id);
        w.srv.identities.set(userId, b64(impostor.signPub));
    }

    it('DM to a user whose identity changed is blocked, nothing is sent', async () => {
        const { w, a1, b1, A1, send } = await setup();
        await send(dm, 'pins bob');
        await swapIdentity(w, 2, [b1.deviceId]);
        a1.directory.invalidate();
        await expect(A1.m.prepareSend(dm, text('after swap'))).rejects.toBeInstanceOf(UserIdentityChangedError);
    });

    it('group leaves out a member whose identity changed and names them', async () => {
        const { w, a1, b1, c1, A1, send } = await setup();
        await send(group, 'pins everyone');
        await swapIdentity(w, 3, [c1.deviceId]);
        a1.directory.invalidate();
        await expect(A1.m.prepareSend(group, text('after swap'))).resolves.toMatchObject({ conversationId: GROUP });
        expect(A1.m.keyChangedUsers(GROUP)).toEqual([3]);
        const toBob = w.srv.groupKeys.get(`${GROUP}:${a1.deviceId}:${b1.deviceId}`);
        expect(toBob).toBeTruthy();
    });

    it('a group without changed identities names nobody', async () => {
        const { A1, send } = await setup();
        await send(group, 'hi');
        expect(A1.m.keyChangedUsers(GROUP)).toEqual([]);
    });
});

