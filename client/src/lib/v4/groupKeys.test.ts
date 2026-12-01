import { describe, expect, it } from 'vitest';
import { api, world } from '../../test/v4world';
import { bindingBytes, type Binding } from './binding';

const CONV = 10;
const CH = new Uint8Array(32).fill(0xc1);

function binding(senderUserId: number, senderDeviceId: number, n: number): Binding {
    return { conversationId: CONV, senderUserId, senderDeviceId, clientMsgId: n.toString(16).padStart(32, '0'), editSeq: 0 };
}

async function setup() {
    const w = world();
    const alice = await w.user(1);
    const bob = await w.user(2);
    const carol = await w.user(3);
    const a = await w.device(alice);
    const b = await w.device(bob);
    const c = await w.device(carol);
    w.conversation(CONV, 'GROUP', [1, 2, 3]);
    /** alice sends one group "message key" mk=n; returns the key message bytes. */
    const send = (n: number) => a.groups.withSender(CONV, async (sender) => {
        const r = await api.groupSenderEncryptBound(sender, new Uint8Array(32).fill(n), bindingBytes(binding(1, a.deviceId, n)), CH);
        return { newSenderBytes: r.newSenderBytes, result: r.ciphertext };
    });
    const read = async (d: typeof b, n: number, data: Uint8Array, claimedUser = 1) => {
        const receiver = await d.groups.receiverFor(CONV, a.deviceId, claimedUser);
        if (!receiver) return null;
        try {
            const r = await api.groupReceiverDecryptBound(receiver, data, bindingBytes(binding(claimedUser, a.deviceId, n)), CH);
            await d.groups.saveReceiver(CONV, a.deviceId, claimedUser, r.newReceiverBytes);
            return r.plaintext[0];
        } catch {
            return null;
        }
    };
    const posts = () => w.srv.calls.filter((x) => x.method === 'POST' && x.url === `/conversations/${CONV}/group-keys`);
    return { w, alice, bob, carol, a, b, c, send, read, posts };
}

describe('GroupKeys', () => {
    it('first send distributes to every other member device, not to own devices', async () => {
        const { w, alice, a, b, c, send, read, posts } = await setup();
        const a2 = await w.device(alice);
        const m1 = await send(1);
        const items = (posts()[0].body as { items: Array<{ recipientDeviceId: number }> }).items.map((i) => i.recipientDeviceId);
        expect(items.sort()).toEqual([b.deviceId, c.deviceId].sort());
        expect(items).not.toContain(a2.deviceId);
        expect(await read(b, 1, m1)).toBe(1);
        expect(await read(c, 1, m1)).toBe(1);
        void a;
    });

    it('a new member gets the chain at the next send; existing devices are not re-sent', async () => {
        const { w, a, b, send, read, posts } = await setup();
        await read(b, 1, await send(1));
        const dave = await w.user(4);
        const d = await w.device(dave);
        w.conversation(CONV, 'GROUP', [1, 2, 3, 4]);
        const m2 = await send(2);
        const second = (posts()[1].body as { items: Array<{ recipientDeviceId: number }> }).items.map((i) => i.recipientDeviceId);
        expect(second).toEqual([d.deviceId]);
        expect(await read(d, 2, m2)).toBe(2);
        expect(await read(b, 2, m2)).toBe(2);
        void a;
    });

    it('removing a member rotates the chain and leaves them out', async () => {
        const { w, b, c, send, read, posts } = await setup();
        await read(c, 1, await send(1));
        w.conversation(CONV, 'GROUP', [1, 2]);          // carol removed
        const m2 = await send(2);
        const second = (posts()[1].body as { items: Array<{ recipientDeviceId: number }> }).items.map((i) => i.recipientDeviceId);
        expect(second).toEqual([b.deviceId]);
        // carol still holds the old chain only: the new message does not open for her
        expect(await read(c, 2, m2)).toBeNull();
        expect(await read(b, 2, m2)).toBe(2);
    });

    it('a forgotten device of a member also triggers rotation', async () => {
        const { w, bob, b, send, read, posts } = await setup();
        const b2 = await w.device(bob);
        await read(b2, 1, await send(1));
        w.srv.devices.delete(b2.deviceId);
        await send(2);
        const second = (posts()[1].body as { items: Array<{ recipientDeviceId: number }> }).items.map((i) => i.recipientDeviceId);
        expect(second.sort()).toEqual([b.deviceId, (await w.srv.as(3).get<{ devices: Array<{ id: number }> }>('/keys/v3/devices/3')).data.devices[0].id].sort());
    });

    it('a receiver is bound to the sender user id', async () => {
        const { b, send, read } = await setup();
        const m1 = await send(1);
        expect(await read(b, 1, m1, 2)).toBeNull();      // server claims the device belongs to bob
        expect(await read(b, 1, m1, 1)).toBe(1);
    });

    it('a distribution sealed for another conversation is rejected', async () => {
        const { w, b, send, read } = await setup();
        await send(1);
        // move alice's distribution for bob to conversation 11 where both are members
        w.conversation(11, 'GROUP', [1, 2]);
        for (const [k, v] of [...w.srv.groupKeys]) {
            if (k.startsWith(`${CONV}:`)) w.srv.groupKeys.set(k.replace(`${CONV}:`, '11:'), v);
        }
        expect(await b.groups.receiverFor(11, [...w.srv.groupKeys.keys()][0].split(':').map(Number)[1], 1)).toBeNull();
        void read;
    });

    it('concurrent sends never reuse a chain step', async () => {
        const { b, send, read } = await setup();
        const [m1, m2] = await Promise.all([send(1), send(2)]);
        expect(await read(b, 1, m1)).toBe(1);
        expect(await read(b, 2, m2)).toBe(2);
    });

    // Review fix (Important): reading many no_key messages must not hammer the inbox route.
    it('inbox fetches are throttled per conversation', async () => {
        const { w, b } = await setup();
        let t = 0;
        b.groups.setClock(() => t);
        const gets = () => w.srv.calls.filter((x) => x.method === 'GET' && x.url.startsWith(`/conversations/${CONV}/group-keys`)).length;
        for (let i = 0; i < 5; i++) await b.groups.receiverFor(CONV, 999, 1, { refresh: true });
        expect(gets()).toBe(1);
        t += 10_001;
        await b.groups.receiverFor(CONV, 999, 1, { refresh: true });
        expect(gets()).toBe(2);
    });

    // Manual check: the per-chat throttle hid a second sender's first message (its key had
    // just been distributed, but the inbox had been fetched for another sender 2 s earlier).
    it('a new sender device is not held back by another sender\'s recent fetch', async () => {
        const { a, b, send } = await setup();
        b.groups.setClock(() => 0);
        await b.groups.receiverFor(CONV, 999, 3, { refresh: true }); // someone else's key fetched first
        await send(1);                                                // alice distributes now
        expect(await b.groups.receiverFor(CONV, a.deviceId, 1)).not.toBeNull();
    });
});

describe('GroupKeys: rogue devices (QA S1)', () => {
    it('rogue distribution refused', async () => {
        const { w, b } = await setup();
        const rogueAlice = await w.user(1);              // a device of alice's account with another identity key
        const r = await w.device(rogueAlice);
        await r.groups.withSender(CONV, async (sender) => {
            const x = await api.groupSenderEncryptBound(sender, new Uint8Array(32).fill(7), bindingBytes(binding(1, r.deviceId, 7)), CH);
            return { newSenderBytes: x.newSenderBytes, result: x.ciphertext };
        });
        expect(await b.groups.receiverFor(CONV, r.deviceId, 1)).toBeNull();
    });
});

