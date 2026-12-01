import { describe, expect, it, vi } from 'vitest';
import { api, world, type SimDevice, type SimUser } from '../../test/v4world';
import type { SendPayload } from '../../test/fakeServer';
import { memoryInboxStore } from './inboxStore';
import { Messenger, type ConvRef, type ServerMessage } from './messenger';
import type { V4Payload } from './payload';
import { KeyRepair } from './repair';

const DM = 10;
const GROUP = 20;
const dm: ConvRef = { id: DM, type: 'DIRECT' };
const group: ConvRef = { id: GROUP, type: 'GROUP' };
const text = (body: string): V4Payload => ({ v: 1, t: 'text', body });
const convs = new Map<number, ConvRef>([[DM, dm], [GROUP, group]]);

function client(u: SimUser, d: SimDevice, clock: { t: number }) {
    const store = memoryInboxStore(d.deviceId);
    const m = new Messenger({
        v4: { wasm: api, ring: u.ring }, sessions: d.sessions, groups: d.groups, directory: d.directory, http: d.http,
        cache: { load: async () => null, save: async () => undefined },
        me: { userId: u.userId, deviceId: d.deviceId }, sendLog: store, now: () => clock.t,
    });
    const repair = new KeyRepair({
        http: d.http, store, messenger: m, me: { userId: u.userId, deviceId: d.deviceId },
        conversation: (id) => convs.get(id) ?? null, now: () => clock.t,
    });
    return { m, repair, store, d };
}

/** bob's device is created first, so the requester has the LOWER device id (Review Focus 1). */
async function setup() {
    const w = world();
    const clock = { t: 1_000_000 };
    const alice = await w.user(1);
    const bob = await w.user(2);
    const carol = await w.user(3);
    const b1 = await w.device(bob);
    const a1 = await w.device(alice);
    const c1 = await w.device(carol);
    w.conversation(DM, 'DIRECT', [1, 2]);
    w.conversation(GROUP, 'GROUP', [1, 2, 3]);
    const A = client(alice, a1, clock);
    const B = client(bob, b1, clock);
    const C = client(carol, c1, clock);
    const send = async (from: typeof A, conv: ConvRef, body: string) =>
        w.srv.send(from.d.userId, await from.m.prepareSend(conv, text(body)) as SendPayload) as unknown as ServerMessage;
    return { w, clock, A, B, C, a1, b1, c1, send };
}

/** Established DM session; bob then wipes his sessions and starts one of his own (never delivered). */
async function brokenDm() {
    const ctx = await setup();
    const { A, B, a1, b1, send } = ctx;
    expect(await B.m.show(dm, await send(A, dm, 'one'), 'socket')).toMatchObject({ ok: true });
    expect(await A.m.show(dm, await send(B, dm, 'two'), 'socket')).toMatchObject({ ok: true });
    await b1.sessionStore.delete(`s:${b1.deviceId}:${a1.deviceId}`);
    await B.m.prepareSend(dm, text('lost reply'));         // bob now has a pendingInit of his own
    const lost = await send(A, dm, 'three');
    expect(await B.m.show(dm, lost, 'socket')).toMatchObject({ ok: false, reason: 'no_key' });
    return { ...ctx, lost };
}

describe('KeyRepair', () => {
    it('repairs a DM after the requester wiped its sessions', async () => {
        const { A, B, lost, b1, a1 } = await brokenDm();
        expect(b1.deviceId).toBeLessThan(a1.deviceId);
        expect(await B.repair.request(dm, lost)).toBe('waiting');
        expect(await A.repair.answerIncoming()).toBe(1);
        expect(await B.repair.settle()).toEqual([
            { conversationId: DM, messageId: lost.id, editSeq: 0, state: 'ok', shown: { ok: true, payload: text('three') } },
        ]);
        expect(await B.store.listRequests()).toEqual([]);
    });

    it('repairs a group message whose sender key never arrived', async () => {
        const { w, A, C, c1, send } = await setup();
        const sent = await send(A, group, 'hello group');
        for (const k of [...w.srv.groupKeys.keys()]) if (k.endsWith(`:${c1.deviceId}`)) w.srv.groupKeys.delete(k);
        expect(await C.m.show(group, sent, 'socket')).toMatchObject({ ok: false, reason: 'no_key' });
        expect(await C.repair.request(group, sent)).toBe('waiting');
        expect(await A.repair.answerIncoming()).toBe(1);
        const [r] = await C.repair.settle();
        expect(r).toMatchObject({ messageId: sent.id, state: 'ok', shown: { ok: true, payload: text('hello group') } });
    });

    it('refused request ends failed', async () => {
        const { A, B, lost } = await brokenDm();
        await A.store.pruneSendLog(Number.MAX_SAFE_INTEGER);   // alice no longer knows whom she wrapped for
        await B.repair.request(dm, lost);
        expect(await A.repair.answerIncoming()).toBe(0);
        expect(await B.repair.settle()).toEqual([{ conversationId: DM, messageId: lost.id, editSeq: 0, state: 'failed' }]);
    });

    it('a second answer that still fails re-requests, third time failed', async () => {
        const { A, B, lost, w } = await brokenDm();
        vi.spyOn(A.m, 'rewrapFor').mockResolvedValue('AAAA');   // answers that never open
        await B.repair.request(dm, lost);
        for (const attempt of [1, 2, 3]) {
            await A.repair.answerIncoming();
            const [r] = await B.repair.settle();
            expect(r.state).toBe(attempt < 3 ? 'waiting' : 'failed');
            expect(w.srv.keyRequests[0].attempts).toBe(attempt < 3 ? attempt + 1 : 3);
        }
    });

    it('waiting survives a reload (state read from the store)', async () => {
        const { B, lost, b1 } = await brokenDm();
        await B.repair.request(dm, lost);
        const reloaded = new KeyRepair({
            http: b1.http, store: B.store, messenger: B.m, me: { userId: 2, deviceId: b1.deviceId },
            conversation: (id) => convs.get(id) ?? null,
        });
        expect(await reloaded.settle()).toEqual([]);
        expect(await B.store.listRequests()).toEqual([[lost.id, expect.objectContaining({ status: 'pending', conversationId: DM })]]);
    });

    it('answerIncoming refuses a ghost device and posts refuse', async () => {
        const { w, A, send, a1 } = await setup();
        const sent = await send(A, dm, 'hi');
        const ghost = 999;
        w.srv.devices.set(ghost, { userId: 2, bundle: w.srv.devices.get(a1.deviceId)!.bundle });
        w.srv.keyRequests.push({ id: 1, messageId: sent.id, editSeq: 0, requesterDeviceId: ghost, senderDeviceId: a1.deviceId, status: 'PENDING', attempts: 1 });
        expect(await A.repair.answerIncoming()).toBe(0);
        expect(w.srv.keyRequests[0].status).toBe('REFUSED');
        expect(w.srv.messages[0].envelopes.some((e) => e.deviceId === ghost)).toBe(false);
    });

    it('answerIncoming answers several requests from one device with one restart', async () => {
        const { A, B, a1, b1, lost, send } = await brokenDm();
        const lost2 = await send(A, dm, 'four');
        expect(await B.m.show(dm, lost2, 'socket')).toMatchObject({ ok: false });
        await B.repair.request(dm, lost);
        await B.repair.request(dm, lost2);
        const restart = vi.spyOn(a1.sessions, 'restart');
        expect(await A.repair.answerIncoming()).toBe(2);
        expect(await Promise.all(restart.mock.results.map((r) => r.value))).toEqual([true, false]);
        const settled = await B.repair.settle();
        expect(settled.map((r) => r.state)).toEqual(['ok', 'ok']);
        void b1;
    });

    it('pruneSendLog drops entries older than 30 days', async () => {
        const { A, clock, send } = await setup();
        const sent = await send(A, dm, 'old');
        clock.t += 31 * 24 * 3600 * 1000;
        await A.repair.pruneSendLog();
        expect(await A.store.loadSend(sent.clientMsgId!, 0)).toBeNull();
    });
});

describe('KeyRepair review fixes (plan 5c final review)', () => {
    it('answerIncoming skips, not refuses, a request when re-wrapping fails transiently', async () => {
        const { A, B, lost, w } = await brokenDm();
        await B.repair.request(dm, lost);
        vi.spyOn(A.m, 'rewrapFor').mockRejectedValueOnce(new Error('bundle fetch failed'));
        expect(await A.repair.answerIncoming()).toBe(0);
        expect(w.srv.keyRequests[0].status).toBe('PENDING');
        expect(await A.repair.answerIncoming()).toBe(1);
    });

    it('answerIncoming keeps reading while a full page comes back', async () => {
        const { w, A, a1, send } = await setup();
        const sent = await send(A, dm, 'many');
        for (let i = 0; i < 101; i++) {
            w.srv.keyRequests.push({ id: i + 1, messageId: sent.id, editSeq: 0, requesterDeviceId: 500 + i, senderDeviceId: a1.deviceId, status: 'PENDING', attempts: 1 });
            w.srv.devices.set(500 + i, { userId: 2, bundle: w.srv.devices.get(a1.deviceId)!.bundle });
        }
        vi.spyOn(A.m, 'rewrapFor').mockResolvedValue('AAAA');
        expect(await A.repair.answerIncoming()).toBe(101);
    });

    it('concurrent settle calls share one run (plus one trailing run)', async () => {
        const { B, lost, b1 } = await brokenDm();
        await B.repair.request(dm, lost);
        const get = vi.spyOn(b1.http, 'get');
        await Promise.all([B.repair.settle(), B.repair.settle(), B.repair.settle()]);
        expect(get.mock.calls.filter(([u]) => String(u).startsWith('/key-requests/outgoing')).length).toBeLessThanOrEqual(2);
    });

    it('settle keeps a request for a chat that is not known yet', async () => {
        const { A, B, lost, b1 } = await brokenDm();
        await B.repair.request(dm, lost);
        await A.repair.answerIncoming();                                 // the answer is there
        const blind = new KeyRepair({ http: b1.http, store: B.store, messenger: B.m, me: { userId: 2, deviceId: b1.deviceId }, conversation: () => null });
        expect(await blind.settle()).toEqual([]);
        expect(await B.store.loadRequest(lost.id)).not.toBeNull();
    });
});
