import { describe, expect, it } from 'vitest';
import { loadWasm, wasmApi } from '../../test/wasm';
import { fakeServer } from '../../test/fakeServer';
import { b64 } from './encoding';
import { approveDevice, createApprovalReceiver, parseApprovalQr, receiveApproval, startApproval } from './approval';

const w = loadWasm();
const api = wasmApi();
const USER = 42;

function accountKeys(): Uint8Array {
    return w.accountKeysBuild(new Uint8Array(64).fill(3), new Uint32Array([1]), new Uint8Array(32).fill(1));
}

describe('device approval', () => {
    it('approve then receive yields the same account keys', async () => {
        const srv = fakeServer();
        const http = srv.as(USER);
        const p = await startApproval(api, http);
        expect(p.qrText).toBe(`vesper-approve1:${p.id}:${p.code}`);
        expect(p.code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
        // the OTP never reaches the server
        expect(JSON.stringify(srv.calls)).not.toContain(p.code);

        expect(await receiveApproval(api, http, p, USER)).toEqual({ status: 'pending' });
        const keys = accountKeys();
        expect(await approveDevice(api, http, { id: p.id, code: p.code.toLowerCase(), userId: USER, accountKeys: keys.slice() }))
            .toBe('approved');
        const got = await receiveApproval(api, http, p, USER);
        expect(got.status).toBe('done');
        expect(Array.from((got as { accountKeys: Uint8Array }).accountKeys)).toEqual(Array.from(keys));
    });

    it('a mistyped code is caught before any request', async () => {
        const srv = fakeServer();
        const p = await startApproval(api, srv.as(USER));
        const before = srv.calls.length;
        const typo = (p.code[0] === 'Z' ? 'Y' : 'Z') + p.code.slice(1);
        expect(await approveDevice(api, srv.as(USER), { id: p.id, code: typo, userId: USER, accountKeys: accountKeys() }))
            .toBe('bad_code');
        expect(srv.calls.length).toBe(before);
    });

    it('a payload sealed for another approval id fails', async () => {
        const srv = fakeServer();
        const http = srv.as(USER);
        const p = await startApproval(api, http);
        const other = await startApproval(api, http);
        // the server hands the approver of `other` the new device key of `p`
        srv.approvals.get(other.id)!.newDevicePub = srv.approvals.get(p.id)!.newDevicePub;
        await approveDevice(api, http, { id: other.id, code: p.code, userId: USER, accountKeys: accountKeys() });
        // ...and moves the payload over to `p`
        const sealed = srv.approvals.get(other.id)!;
        Object.assign(srv.approvals.get(p.id)!, { approverPub: sealed.approverPub, payload: sealed.payload });
        expect(await receiveApproval(api, http, p, USER)).toEqual({ status: 'failed' });
    });

    it('a server-substituted newDevicePub fails', async () => {
        const srv = fakeServer();
        const http = srv.as(USER);
        const p = await startApproval(api, http);
        const mitm = await api.approvalGenerateKeypair();
        srv.approvals.get(p.id)!.newDevicePub = b64(mitm.keypair.slice(32));
        expect(await approveDevice(api, http, { id: p.id, code: p.code, userId: USER, accountKeys: accountKeys() }))
            .toBe('approved');
        expect(await receiveApproval(api, http, p, USER)).toEqual({ status: 'failed' });
    });

    it('a payload for another user fails', async () => {
        const srv = fakeServer();
        const http = srv.as(USER);
        const p = await startApproval(api, http);
        await approveDevice(api, http, { id: p.id, code: p.code, userId: USER + 1, accountKeys: accountKeys() });
        expect(await receiveApproval(api, http, p, USER)).toEqual({ status: 'failed' });
    });

    it('reports a missing or already approved session', async () => {
        const srv = fakeServer();
        const http = srv.as(USER);
        const p = await startApproval(api, http);
        await approveDevice(api, http, { id: p.id, code: p.code, userId: USER, accountKeys: accountKeys() });
        expect(await approveDevice(api, http, { id: p.id, code: p.code, userId: USER, accountKeys: accountKeys() }))
            .toBe('conflict');
        expect(await approveDevice(api, srv.as(USER + 1), { id: p.id, code: p.code, userId: USER, accountKeys: accountKeys() }))
            .toBe('not_found');
    });

    it('parseApprovalQr rejects other prefixes, uppercase ids and long tails', () => {
        const id = 'a'.repeat(32);
        expect(parseApprovalQr(`vesper-approve1:${id}:ABCD-EFGH`)).toEqual({ id, code: 'ABCD-EFGH' });
        expect(parseApprovalQr(`vesper-approve2:${id}:ABCD`)).toBeNull();
        expect(parseApprovalQr(`https://evil/?vesper-approve1:${id}:ABCD`)).toBeNull();
        expect(parseApprovalQr(`vesper-approve1:${'A'.repeat(32)}:ABCD`)).toBeNull();
        expect(parseApprovalQr(`vesper-approve1:${id}:${'A'.repeat(65)}`)).toBeNull();
        expect(parseApprovalQr(`vesper-approve1:${id}:`)).toBeNull();
    });

    // Review fixes: a second approver (or a retry) must not consume the payload, and two
    // overlapping polls on the new device must not lose a successful approval.
    it('an approver retry after approval leaves the payload for the new device', async () => {
        const srv = fakeServer();
        const http = srv.as(USER);
        const p = await startApproval(api, http);
        await approveDevice(api, http, { id: p.id, code: p.code, userId: USER, accountKeys: accountKeys() });
        expect(await approveDevice(api, http, { id: p.id, code: p.code, userId: USER, accountKeys: accountKeys() }))
            .toBe('conflict');
        expect((await receiveApproval(api, http, p, USER)).status).toBe('done');
    });

    it('overlapping polls yield one done and claim once', async () => {
        const srv = fakeServer();
        const http = srv.as(USER);
        const p = await startApproval(api, http);
        await approveDevice(api, http, { id: p.id, code: p.code, userId: USER, accountKeys: accountKeys() });
        const poll = createApprovalReceiver(api, http, p, USER);
        const [a, b] = await Promise.all([poll(), poll()]);
        expect(a.status).toBe('done');
        expect(b).toBe(a);
        expect(srv.calls.filter((c) => c.url.endsWith('/claim')).length).toBe(1);
        expect(await poll()).toBe(a);
    });
});
