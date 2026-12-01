import { describe, expect, it } from 'vitest';
import { loadWasm, wasmApi } from '../../test/wasm';
import { fakeServer, type FakeServer } from '../../test/fakeServer';
import { KeyRingStore, memoryKeyValueStore } from './keyRingStore';
import { b64 } from './encoding';
import {
    bootstrap, completeApproval, createAccountKeys, forgetThisDevice, replaceRecoveryKey,
    unlockWithRecoveryKey, type AccountDeps,
} from './accountSetup';

const w = loadWasm();
const api = wasmApi();
const USER = 7;

/** One browser profile of `userId` talking to `srv`. */
function browser(srv: FakeServer, userId = USER) {
    const kv = memoryKeyValueStore();
    const store = new KeyRingStore(kv, async (b) => w.accountKeysValidate(b), api);
    let cleared = 0;
    const deps: AccountDeps = {
        api, http: srv.as(userId), store, userId, userAgent: 'Firefox test',
        clearLocalCaches: async () => { cleared++; },
    };
    return { deps, kv, cleared: () => cleared };
}

async function setUp(srv: FakeServer) {
    const b = browser(srv);
    const { recoveryKey, commit } = await createAccountKeys(b.deps);
    const state = await commit(recoveryKey);
    return { ...b, recoveryKey, state };
}

const posts = (srv: FakeServer, url: string) => srv.calls.filter((c) => c.method === 'POST' && c.url === url).length;

describe('account setup', () => {
    it('new account: setup, then the same browser is ready after reload', async () => {
        const srv = fakeServer();
        const b = browser(srv);
        expect(await bootstrap(b.deps)).toEqual({ kind: 'needs-setup' });
        const { recoveryKey, commit } = await createAccountKeys(b.deps);
        expect(recoveryKey).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
        const state = await commit(recoveryKey.toLowerCase().replaceAll('-', ' '));
        expect(state).toMatchObject({ kind: 'ready' });
        expect(srv.blobs.get(USER)).toMatch(/^rk1:/);
        expect(srv.devices.size).toBe(1);

        const again = await bootstrap(b.deps);
        expect(again.kind).toBe('ready');
        if (again.kind !== 'ready' || typeof state === 'string' || state.kind !== 'ready') throw new Error('unreachable');
        expect(again.device.deviceId).toBe(state.device.deviceId);
        expect(again.ring.current).toBe(1);
        expect(again.identitySignPub.length).toBe(32);
        expect(posts(srv, '/devices')).toBe(1);
    });

    it('existing account without local keys needs keys', async () => {
        const srv = fakeServer();
        await setUp(srv);
        const other = browser(srv);
        expect(await bootstrap(other.deps)).toEqual({ kind: 'needs-keys' });
        expect(srv.devices.size).toBe(1);
    });

    it('no blob but devices exist → inconsistent_account, nothing uploaded', async () => {
        const srv = fakeServer();
        await setUp(srv);
        srv.blobs.delete(USER); // a malicious or broken server "forgets" the blob
        const other = browser(srv);
        const callsBefore = srv.calls.length;
        expect(await bootstrap(other.deps)).toEqual({ kind: 'error', reason: 'inconsistent_account' });
        expect(srv.calls.slice(callsBefore).every((c) => c.method === 'GET')).toBe(true);
    });

    it('wrong retyped key → mismatch, nothing uploaded', async () => {
        const srv = fakeServer();
        const b = browser(srv);
        const { recoveryKey, commit } = await createAccountKeys(b.deps);
        const other = (await api.recoveryKeyGenerate()).display;
        expect(other).not.toBe(recoveryKey);
        expect(await commit(other)).toBe('mismatch');
        expect(await commit('not a key')).toBe('mismatch');
        expect(srv.blobs.size).toBe(0);
        expect(srv.devices.size).toBe(0);
        // the right key still works afterwards
        expect((await commit(recoveryKey)) as { kind: string }).toMatchObject({ kind: 'ready' });
    });

    it('losing the setup race → taken and local keys wiped', async () => {
        const srv = fakeServer();
        const a = browser(srv);
        const b = browser(srv);
        const ka = await createAccountKeys(a.deps);
        const kb = await createAccountKeys(b.deps);
        expect(await ka.commit(ka.recoveryKey)).toMatchObject({ kind: 'ready' });
        expect(await kb.commit(kb.recoveryKey)).toBe('taken');
        expect(await b.kv.get(`ring:${USER}`)).toBeUndefined();
        expect(await bootstrap(b.deps)).toEqual({ kind: 'needs-keys' });
        expect(srv.devices.size).toBe(1);
    });

    it('Recovery Key unlock → ready; wrong key → bad_key; typo → typo', async () => {
        const srv = fakeServer();
        const first = await setUp(srv);
        const other = browser(srv);
        const wrong = (await api.recoveryKeyGenerate()).display;
        expect(await unlockWithRecoveryKey(other.deps, wrong)).toBe('bad_key');
        const typo = (first.recoveryKey[0] === 'Z' ? 'Y' : 'Z') + first.recoveryKey.slice(1);
        expect(await unlockWithRecoveryKey(other.deps, typo)).toBe('typo');
        expect(srv.devices.size).toBe(1);
        const state = await unlockWithRecoveryKey(other.deps, first.recoveryKey);
        expect(state).toMatchObject({ kind: 'ready' });
        expect(srv.devices.size).toBe(2);
        expect((await bootstrap(other.deps)).kind).toBe('ready');
    });

    it('approval hands over the account keys → ready with the same ring', async () => {
        const srv = fakeServer();
        const first = await setUp(srv);
        const keys = await first.deps.store.exportAccountKeys(USER);
        const other = browser(srv);
        expect(await completeApproval(other.deps, keys!)).toMatchObject({ kind: 'ready' });
        expect(Array.from((await other.deps.store.exportAccountKeys(USER))!))
            .toEqual(Array.from((await first.deps.store.exportAccountKeys(USER))!));
    });

    it('device removed on the server → local keys wiped, needs-keys, no re-registration', async () => {
        const srv = fakeServer();
        const b = await setUp(srv);
        srv.devices.clear();
        const before = posts(srv, '/devices');
        expect(await bootstrap(b.deps)).toEqual({ kind: 'needs-keys' });
        expect(posts(srv, '/devices')).toBe(before);
        expect(await b.kv.get(`ring:${USER}`)).toBeUndefined();
        expect(await b.kv.get(`dev:${USER}`)).toBeUndefined();
        // review fix: the device's caches go too, not only its keys
        expect(b.cleared()).toBe(1);
    });

    it('device limit → error device_limit and nothing stored', async () => {
        const srv = fakeServer();
        const first = await setUp(srv);
        for (let i = 0; i < 9; i++) srv.devices.set(100 + i, { userId: USER, bundle: `b${i}` });
        const other = browser(srv);
        expect(await unlockWithRecoveryKey(other.deps, first.recoveryKey))
            .toEqual({ kind: 'error', reason: 'device_limit' });
        expect(await other.kv.get(`ring:${USER}`)).toBeUndefined();
    });

    it('replaceRecoveryKey with bad 2FA → bad_2fa, the old blob stays, and the same key can be saved with a fresh code', async () => {
        const srv = fakeServer();
        const b = await setUp(srv);
        const old = srv.blobs.get(USER);
        srv.twoFactor.set(USER, '123456');
        const r = await replaceRecoveryKey(b.deps);
        expect(await r.commit('wrong', '123456')).toBe('mismatch');
        expect(await r.commit(r.recoveryKey, '000000')).toBe('bad_2fa');
        expect(await r.commit(r.recoveryKey)).toBe('bad_2fa');
        expect(srv.blobs.get(USER)).toBe(old);
        // the code is asked for at save time, so a fresh one works with the same new key
        expect(await r.commit(r.recoveryKey, '123456')).toBe('ok');
        expect(srv.blobs.get(USER)).not.toBe(old);
        const other = browser(srv);
        expect(await unlockWithRecoveryKey(other.deps, b.recoveryKey)).toBe('bad_key');
        expect(await unlockWithRecoveryKey(other.deps, r.recoveryKey)).toMatchObject({ kind: 'ready' });
    });

    it('create sends the identity key and a signature the server verifies (QA S1)', async () => {
        const srv = fakeServer();
        const b = await setUp(srv);
        expect(b.state).toMatchObject({ kind: 'ready' });
        const put = srv.calls.find((c) => c.method === 'PUT' && c.url === '/keys/recovery-blob')!;
        const body = put.body as { identitySignPub?: string; sig?: string };
        expect(body.identitySignPub).toBe(b64((b.state as { identitySignPub: Uint8Array }).identitySignPub));
        expect(body.sig).toBeTypeOf('string');
        expect(srv.identities.get(USER)).toBe(body.identitySignPub);
    });

    it('replace signs the current and the new blob (QA S1)', async () => {
        const srv = fakeServer();
        const b = await setUp(srv);
        const r = await replaceRecoveryKey(b.deps);
        expect(await r.commit(r.recoveryKey)).toBe('ok');
        const last = srv.calls.filter((c) => c.method === 'PUT' && c.url === '/keys/recovery-blob').at(-1)!;
        expect((last.body as { replace?: boolean; sig?: string }).replace).toBe(true);
        expect((last.body as { sig?: string }).sig).toBeTypeOf('string');
    });

    it('replace after the blob changed elsewhere fails and keeps local keys (QA S1)', async () => {
        const srv = fakeServer();
        const b = await setUp(srv);
        const r = await replaceRecoveryKey(b.deps);
        srv.tamper = (method, url, data) => {
            if (method === 'GET' && url === '/keys/recovery-blob') return { blob: 'rk1:c3RhbGU=' };
            return data;
        };
        expect(await r.commit(r.recoveryKey)).toBe('network');
        srv.tamper = undefined;
        expect(await bootstrap(b.deps)).toMatchObject({ kind: 'ready' });
        expect(await unlockWithRecoveryKey(browser(srv).deps, b.recoveryKey)).toMatchObject({ kind: 'ready' });
    });

    it('forgetThisDevice removes the device, wipes keys and caches, and logs out', async () => {
        const srv = fakeServer();
        const b = await setUp(srv);
        await forgetThisDevice(b.deps);
        expect(srv.devices.size).toBe(0);
        expect(await b.kv.get(`ring:${USER}`)).toBeUndefined();
        expect(b.cleared()).toBe(1);
        expect(posts(srv, '/auth/logout')).toBe(1);
        // Forgetting the own device must not also end the account's other sessions (owner, S3).
        expect(srv.calls.filter((c) => c.method === 'DELETE').map((c) => c.url))
            .toEqual([expect.stringMatching(/^\/devices\/\d+\?endOtherSessions=false$/)]);
    });

    it('a network failure in bootstrap is reported, nothing is wiped', async () => {
        const srv = fakeServer();
        const b = await setUp(srv);
        const http = b.deps.http;
        const down = { ...http, get: async () => { throw new Error('offline'); } };
        expect(await bootstrap({ ...b.deps, http: down })).toEqual({ kind: 'error', reason: 'network' });
        expect(await b.kv.get(`ring:${USER}`)).toBeDefined();
    });
});
