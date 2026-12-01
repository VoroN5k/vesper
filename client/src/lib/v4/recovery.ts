// Recovery Key and account-key helpers (M2 design §6, §8). The Recovery blob is sealed in
// WASM (Rust recovery_key.rs); here it only gets its "rk1:" prefix and base64. The Recovery
// Key itself never leaves the device.
import type { WasmApi } from '../cryptoWorkerClient';
import { b64, unb64 } from './encoding';

type Api = Pick<WasmApi, 'recoveryKeyGenerate' | 'recoveryKeyNormalize' | 'recoverySeal' | 'recoveryOpen' | 'accountKeysBuild'>;

export const RECOVERY_BLOB_PREFIX = 'rk1:';

/** A new Recovery Key in display form (XXXX-XXXX-…). */
export async function newRecoveryKey(api: Api): Promise<string> {
    return (await api.recoveryKeyGenerate()).display;
}

/** Canonical display form of user input, or null on a typo. */
export async function normalizeRecoveryKey(api: Api, input: string): Promise<string | null> {
    try {
        return (await api.recoveryKeyNormalize(input)).display;
    } catch {
        return null;
    }
}

/** "rk1:" + base64 of the account keys sealed for `userId`; wipes `accountKeys`. */
export async function sealRecoveryBlob(api: Api, recoveryKey: string, userId: number, accountKeys: Uint8Array): Promise<string> {
    try {
        const { blob } = await api.recoverySeal(recoveryKey, userId, accountKeys);
        return RECOVERY_BLOB_PREFIX + b64(blob);
    } finally {
        accountKeys.fill(0);
    }
}

/** The account-key bytes, or null (wrong key, other user, malformed blob). Callers wipe the result. */
export async function openRecoveryBlob(api: Api, recoveryKey: string, userId: number, blob: string): Promise<Uint8Array | null> {
    if (!blob.startsWith(RECOVERY_BLOB_PREFIX)) return null;
    const bytes = unb64(blob.slice(RECOVERY_BLOB_PREFIX.length));
    if (!bytes) return null;
    try {
        return (await api.recoveryOpen(recoveryKey, userId, bytes)).accountKeys;
    } catch {
        return null;
    }
}

/** Account-key payload from the identity secret and the history-key ring (validated in Rust). */
export async function buildAccountKeys(
    api: Api, identitySecret: Uint8Array, ring: Array<{ version: number; key: Uint8Array }>,
): Promise<Uint8Array> {
    const versions = new Uint32Array(ring.map((r) => r.version));
    const keys = new Uint8Array(32 * ring.length);
    ring.forEach((r, i) => keys.set(r.key, i * 32));
    try {
        return (await api.accountKeysBuild(identitySecret, versions, keys)).accountKeys;
    } finally {
        keys.fill(0);
    }
}
