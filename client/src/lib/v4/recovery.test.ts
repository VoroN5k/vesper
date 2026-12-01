import { describe, expect, it } from 'vitest';
import { wasmApi } from '../../test/wasm';
import { buildAccountKeys, newRecoveryKey, normalizeRecoveryKey, openRecoveryBlob, sealRecoveryBlob } from './recovery';

const api = wasmApi();
const ring = [{ version: 1, key: new Uint8Array(32).fill(1) }];

describe('Recovery Key helpers', () => {
    it('seals and opens the account keys for one user', async () => {
        const accountKeys = await buildAccountKeys(api, new Uint8Array(64).fill(3), ring);
        const rk = await newRecoveryKey(api);
        const blob = await sealRecoveryBlob(api, rk, 42, accountKeys.slice());
        expect(blob.startsWith('rk1:')).toBe(true);
        expect(Array.from((await openRecoveryBlob(api, rk, 42, blob))!)).toEqual(Array.from(accountKeys));
    });

    it('returns null for another user, a wrong key or a malformed blob', async () => {
        const accountKeys = await buildAccountKeys(api, new Uint8Array(64).fill(3), ring);
        const rk = await newRecoveryKey(api);
        const blob = await sealRecoveryBlob(api, rk, 42, accountKeys);
        expect(await openRecoveryBlob(api, rk, 43, blob)).toBeNull();
        expect(await openRecoveryBlob(api, await newRecoveryKey(api), 42, blob)).toBeNull();
        expect(await openRecoveryBlob(api, rk, 42, `rk2:${blob.slice(4)}`)).toBeNull();
        expect(await openRecoveryBlob(api, rk, 42, 'rk1:not base64!')).toBeNull();
        expect(await openRecoveryBlob(api, 'garbage', 42, blob)).toBeNull();
    });

    it('normalizes forgiving input and rejects a typo', async () => {
        const rk = await newRecoveryKey(api);
        expect(await normalizeRecoveryKey(api, rk.toLowerCase().replaceAll('-', ' – '))).toBe(rk);
        // Pasted with a newline, no-break spaces and em dashes (through the worker dispatch).
        expect(await normalizeRecoveryKey(api, `${rk.replaceAll('-', ' — ')}\n`)).toBe(rk);
        const typo = (rk[0] === 'A' ? 'B' : 'A') + rk.slice(1);
        expect(await normalizeRecoveryKey(api, typo)).toBeNull();
    });

    it('refuses a ring with a duplicate version', async () => {
        await expect(buildAccountKeys(api, new Uint8Array(64), [...ring, { version: 1, key: new Uint8Array(32) }]))
            .rejects.toThrow();
    });
});
