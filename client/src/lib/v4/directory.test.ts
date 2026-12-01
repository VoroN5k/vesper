import { describe, expect, it } from 'vitest';
import { fakeServer } from '../../test/fakeServer';
import { b64 } from './encoding';
import { DeviceDirectory, UntrustedDeviceError, UserIdentityChangedError } from './directory';

/** A 161-byte bundle whose identity signing key (bytes 0..32) is `sign` repeated, rest `n`. */
const bundle = (sign: number, n: number) => {
    const b = new Uint8Array(161).fill(n);
    b.fill(sign, 0, 32);
    return b64(b);
};
const key = (sign: number) => b64(new Uint8Array(32).fill(sign));

const ME = 7;
const MY_DEVICE = 1;

function setup() {
    const srv = fakeServer();
    srv.identities.set(7, key(70));
    srv.identities.set(8, key(80));
    srv.devices.set(1, { userId: 7, bundle: bundle(70, 1) });
    srv.devices.set(2, { userId: 7, bundle: bundle(70, 2) });
    srv.devices.set(3, { userId: 8, bundle: bundle(80, 3) });
    let t = 0;
    const meta = new Map<string, unknown>();
    const pins = { getMeta: async (k: string) => meta.get(k) ?? null, putMeta: async (k: string, v: unknown) => { meta.set(k, v); } };
    const dir = new DeviceDirectory(srv.as(ME), {
        ttlMs: 1000, now: () => t, pins,
        me: { userId: ME, deviceId: MY_DEVICE, identitySignPub: new Uint8Array(32).fill(70) },
    });
    const gets = (url: string) => srv.calls.filter((c) => c.method === 'GET' && c.url === url).length;
    return { srv, dir, meta, gets, tick: (ms: number) => { t += ms; } };
}

describe('DeviceDirectory', () => {
    it('lists a user\'s devices with decoded bundles and caches them for ttlMs', async () => {
        const { dir, gets, tick } = setup();
        const devs = await dir.devicesOf(7);
        expect(devs.map((d) => d.id)).toEqual([1, 2]);
        expect(devs[0].bundle.length).toBe(161);
        await dir.devicesOf(7);
        expect(gets('/keys/v3/devices/7')).toBe(1);
        tick(1001);
        await dir.devicesOf(7);
        expect(gets('/keys/v3/devices/7')).toBe(2);
    });

    it('drops rows with malformed bundles or ids', async () => {
        const { srv, dir } = setup();
        srv.devices.set(4, { userId: 7, bundle: b64(new Uint8Array(160)) });
        srv.devices.set(5, { userId: 7, bundle: 'not base64!' });
        srv.tamper = (method, url, data) => url === '/keys/v3/devices/7'
            ? { ...(data as object), devices: [...(data as { devices: unknown[] }).devices, { id: -1, bundle: bundle(70, 9) }, { id: 'x', bundle: bundle(70, 9) }, null] }
            : data;
        expect((await dir.devicesOf(7)).map((d) => d.id)).toEqual([1, 2]);
    });

    it('returns a single bundle, null when missing or malformed', async () => {
        const { srv, dir } = setup();
        expect((await dir.bundleOf(3))?.[40]).toBe(3);
        expect(await dir.bundleOf(99)).toBeNull();
        srv.devices.set(6, { userId: 8, bundle: b64(new Uint8Array(10)) });
        expect(await dir.bundleOf(6)).toBeNull();
    });

    it('invalidate forces a refetch; failures are not cached', async () => {
        const { srv, dir, gets } = setup();
        await dir.devicesOf(7);
        dir.invalidate(7);
        await dir.devicesOf(7);
        expect(gets('/keys/v3/devices/7')).toBe(2);
        srv.tamper = () => { throw new Error('offline'); };
        await expect(dir.devicesOf(8)).rejects.toThrow();
        srv.tamper = undefined;
        expect((await dir.devicesOf(8)).map((d) => d.id)).toEqual([3]);
    });

    it('lists conversation members', async () => {
        const { srv, dir } = setup();
        srv.conversations.set(10, { type: 'GROUP', members: [7, 8, 9] });
        expect(await dir.membersOf(10)).toEqual([7, 8, 9]);
    });

    // QA S1: devices are trusted only when they carry their user's pinned identity key.
    describe('identity binding (QA S1)', () => {
        it('drops a device signed by another key', async () => {
            const { srv, dir } = setup();
            srv.tamper = (method, url, data) => url === '/keys/v3/devices/8'
                ? { ...(data as object), devices: [...(data as { devices: unknown[] }).devices, { id: 9, bundle: bundle(99, 9) }] }
                : data;
            expect((await dir.devicesOf(8)).map((d) => d.id)).toEqual([3]);
        });

        it('first contact pins the user', async () => {
            const { dir, meta } = setup();
            await dir.devicesOf(8);
            expect(meta.get(`uid:${MY_DEVICE}:8`)).toEqual({ v: 1, sign: new Uint8Array(32).fill(80) });
        });

        it('server swaps identity and all bundles → UserIdentityChangedError, pin kept', async () => {
            const { srv, dir, meta } = setup();
            await dir.devicesOf(8);
            srv.identities.set(8, key(81));
            srv.devices.set(3, { userId: 8, bundle: bundle(81, 3) });
            dir.invalidate(8);
            const err = await dir.devicesOf(8).catch((e: unknown) => e);
            expect(err).toBeInstanceOf(UserIdentityChangedError);
            expect((err as UserIdentityChangedError).userId).toBe(8);
            expect(meta.get(`uid:${MY_DEVICE}:8`)).toEqual({ v: 1, sign: new Uint8Array(32).fill(80) });
        });

        it('own foreign device dropped, own identity never taken from the server', async () => {
            const { srv, dir, meta } = setup();
            srv.tamper = (method, url, data) => url === '/keys/v3/devices/7'
                ? { identitySignPub: key(99), devices: [...(data as { devices: unknown[] }).devices, { id: 4, bundle: bundle(99, 4) }] }
                : data;
            expect((await dir.devicesOf(7)).map((d) => d.id)).toEqual([1, 2]);
            expect(meta.has(`uid:${MY_DEVICE}:7`)).toBe(false);
        });

        it('a user whose server identity is missing gets no trusted devices', async () => {
            const { srv, dir } = setup();
            srv.tamper = (method, url, data) => url === '/keys/v3/devices/8' ? { ...(data as object), identitySignPub: null } : data;
            expect(await dir.devicesOf(8)).toEqual([]);
        });

        it('deviceOf returns the owner and refuses a bundle without the owner\'s key', async () => {
            const { srv, dir } = setup();
            expect(await dir.deviceOf(3)).toMatchObject({ userId: 8 });
            srv.devices.set(9, { userId: 8, bundle: bundle(99, 9) });
            expect(await dir.deviceOf(9)).toBeNull();
            // A rogue device is not "missing": callers must refuse it, not retry later.
            await expect(dir.bundleOf(9)).rejects.toBeInstanceOf(UntrustedDeviceError);
        });

        // Final review M1: a failed pin read must not look like a first contact.
        it('a failing pin read refuses instead of re-pinning from the server', async () => {
            const srv = fakeServer();
            srv.identities.set(8, key(80));
            srv.devices.set(3, { userId: 8, bundle: bundle(80, 3) });
            let writes = 0;
            const dir = new DeviceDirectory(srv.as(ME), {
                ttlMs: 0,
                pins: { getMeta: async () => { throw new Error('idb busy'); }, putMeta: async () => { writes++; } },
                me: { userId: ME, deviceId: MY_DEVICE, identitySignPub: new Uint8Array(32).fill(70) },
            });
            await expect(dir.devicesOf(8)).rejects.toThrow();
            expect(writes).toBe(0);
        });

        it('deviceOf of a user whose identity changed throws', async () => {
            const { srv, dir } = setup();
            await dir.devicesOf(8);
            srv.identities.set(8, key(81));
            srv.devices.set(3, { userId: 8, bundle: bundle(81, 3) });
            dir.invalidate();
            await expect(dir.deviceOf(3)).rejects.toBeInstanceOf(UserIdentityChangedError);
        });
    });
});
