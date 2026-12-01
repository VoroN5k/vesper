// Test helper: simulated users and devices against one fakeServer, each device with its own
// real keys (WASM), DR sessions, directory and group-key state.
import { wasmApi } from './wasm';
import { fakeServer, type FakeServer } from './fakeServer';
import { buildDeviceBundle, generateDeviceKeys, type DeviceKeys } from '../lib/v4/deviceKeys';
import { b64 } from '../lib/v4/encoding';
import { DeviceSessions, memorySessionStore, type SessionStore } from '../lib/v4/sessions';
import { DeviceDirectory } from '../lib/v4/directory';
import { GroupKeys, memoryGroupStore } from '../lib/v4/groupKeys';
import { importHistoryKey } from '../lib/v4/historyEnvelope';
import type { Http } from '../lib/v4/http';

export const api = wasmApi();

export interface SimDevice {
    userId: number;
    deviceId: number;
    keys: DeviceKeys;
    http: Http;
    sessions: DeviceSessions;
    /** The device's DR session store (tests wipe it to simulate lost state). */
    sessionStore: SessionStore;
    directory: DeviceDirectory;
    groups: GroupKeys;
}

export interface SimUser {
    userId: number;
    seed: Uint8Array;
    signPub: Uint8Array;
    /** History key ring shared by all of the user's devices. */
    ring: { userId: number; current: number; keys: Map<number, CryptoKey> };
    devices: SimDevice[];
}

export function world() {
    const srv: FakeServer = fakeServer();
    let nextDevice = 100;

    async function user(userId: number): Promise<SimUser> {
        const { keypair } = await api.generateSigningKeypair();
        const hk = crypto.getRandomValues(new Uint8Array(32));
        const ring = { userId, current: 1, keys: new Map([[1, await importHistoryKey(hk)]]) };
        return { userId, seed: keypair.slice(0, 32), signPub: keypair.slice(32, 64), ring, devices: [] };
    }

    async function device(u: SimUser): Promise<SimDevice> {
        const deviceId = nextDevice++;
        const keys: DeviceKeys = { ...(await generateDeviceKeys(api, u.seed)), deviceId };
        srv.devices.set(deviceId, { userId: u.userId, bundle: b64(buildDeviceBundle(u.signPub, keys)) });
        const http = srv.as(u.userId);
        const sessionStore = memorySessionStore();
        const directory = new DeviceDirectory(http, {
            ttlMs: 0, pins: sessionStore, me: { userId: u.userId, deviceId, identitySignPub: u.signPub },
        });
        const sessions = new DeviceSessions({
            api, store: sessionStore, me: keys, bundleOf: (id) => directory.bundleOf(id),
            verifyPeer: (peer, user, dh) => directory.vouches(peer, user, dh),
        });
        const groups = new GroupKeys({
            api, http, store: memoryGroupStore(), sessions, directory, me: { userId: u.userId, deviceId },
        });
        const d = { userId: u.userId, deviceId, keys, http, sessions, sessionStore, directory, groups };
        u.devices.push(d);
        return d;
    }

    function conversation(id: number, type: 'DIRECT' | 'GROUP', members: number[]) {
        srv.conversations.set(id, { type, members });
    }

    return { srv, user, device, conversation };
}
