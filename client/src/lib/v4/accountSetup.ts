// Account lifecycle on one device (M2 design §8, §9): first-device setup with a Recovery
// Key, unlocking with the Recovery Key, taking over keys from an approving device, and
// forgetting this device. Pure orchestration over injected deps; the hook (useAccount)
// only holds the resulting state.
//
// Rules worth keeping in mind:
// - The client registers a device (POST /devices) only right after it obtained the account
//   keys (setup, Recovery Key, approval) — never while starting up — so a device forgotten
//   from another device cannot silently come back.
// - "No Recovery blob" from the server while the account has devices is treated as an
//   error, never as a new account: a malicious server must not make us create a second
//   identity.
import type { WasmApi } from '../cryptoWorkerClient';
import { b64 } from './encoding';
import { buildDeviceBundle, generateDeviceKeys, type DeviceKeys } from './deviceKeys';
import { httpStatus, type Http } from './http';
import type { KeyRingStore, LoadedRing } from './keyRingStore';
import { buildAccountKeys, newRecoveryKey, normalizeRecoveryKey, openRecoveryBlob, sealRecoveryBlob } from './recovery';
import { rkCreateMessage, rkReplaceMessage } from './recoverySig';

export type AccountState =
    | { kind: 'ready'; ring: LoadedRing; device: DeviceKeys; identitySignPub: Uint8Array }
    /** Brand-new account: this device creates the keys. */
    | { kind: 'needs-setup' }
    /** The account exists: approve from an own device or enter the Recovery Key. */
    | { kind: 'needs-keys' }
    | { kind: 'error'; reason: 'inconsistent_account' | 'device_limit' | 'network' };

export type AccountApi = Pick<WasmApi,
    'generateSigningKeypair' | 'generateKeyAgreementKeypair' | 'sign' | 'signingPublicFromSeed'
    | 'accountKeysBuild' | 'recoveryKeyGenerate' | 'recoveryKeyNormalize' | 'recoverySeal' | 'recoveryOpen'>;

export interface AccountDeps {
    api: AccountApi;
    http: Http;
    store: KeyRingStore;
    userId: number;
    userAgent: string;
    /** Wipes this device's DR sessions and message caches (cryptoDb). */
    clearLocalCaches?: () => Promise<void>;
}

/** Account-key layout (Rust AccountKeys): 0x01 ‖ ed25519_seed(32) ‖ x25519_secret(32) ‖ … */
const SEED_START = 1;
const SEED_END = 33;
const HISTORY_KEY_LEN = 32;

const NETWORK: AccountState = { kind: 'error', reason: 'network' };

async function identitySignPub(deps: AccountDeps, accountKeys: Uint8Array): Promise<Uint8Array> {
    const seed = accountKeys.slice(SEED_START, SEED_END);
    try {
        return (await deps.api.signingPublicFromSeed(seed)).publicKey;
    } finally {
        seed.fill(0);
    }
}

/** Works out where this device stands. Never registers a device. */
export async function bootstrap(deps: AccountDeps): Promise<AccountState> {
    const { http, store, userId } = deps;
    try {
        const ring = await store.loadRing(userId);
        const device = ring ? await store.loadDeviceKeys(userId) : null;
        if (ring && device && device.deviceId > 0) {
            const { data } = await http.get<Array<{ id: number }>>('/devices/me');
            if (data.some((d) => d.id === device.deviceId)) {
                const bytes = await store.exportAccountKeys(userId);
                if (bytes) {
                    try {
                        return { kind: 'ready', ring, device, identitySignPub: await identitySignPub(deps, bytes) };
                    } finally {
                        bytes.fill(0);
                    }
                }
            }
        }
        // Forgotten from another device, or a half-finished setup: start over on this device.
        if (ring || device) {
            device?.dhSecret.fill(0);
            device?.spkSecret.fill(0);
            await store.forget(userId);
            await deps.clearLocalCaches?.();
        }

        const { data: blob } = await http.get<{ blob: string | null }>('/keys/recovery-blob');
        if (blob.blob) return { kind: 'needs-keys' };
        const { data: devices } = await http.get<unknown[]>('/devices/me');
        return devices.length === 0 ? { kind: 'needs-setup' } : { kind: 'error', reason: 'inconsistent_account' };
    } catch {
        return NETWORK;
    }
}

/**
 * Registers this device for `accountKeys`, then stores keys and ring locally.
 * Wipes `accountKeys`. Nothing is stored when registration fails.
 */
/**
 * Signs `message` with the account identity key from `accountKeys` (QA S1); returns the key
 * and signature as base64. `accountKeys` is not wiped here; the seed copy is.
 */
async function identitySign(api: AccountApi, accountKeys: Uint8Array, message: Uint8Array): Promise<{ identitySignPub: string; sig: string }> {
    const seed = accountKeys.slice(SEED_START, SEED_END);
    try {
        const { publicKey } = await api.signingPublicFromSeed(seed);
        const { sig } = await api.sign(seed, message);
        return { identitySignPub: b64(publicKey), sig: b64(sig) };
    } finally {
        seed.fill(0);
    }
}

async function install(deps: AccountDeps, accountKeys: Uint8Array): Promise<AccountState> {
    const { api, http, store, userId } = deps;
    const seed = accountKeys.slice(SEED_START, SEED_END);
    let device: DeviceKeys | null = null;
    try {
        device = await generateDeviceKeys(api, seed);
        const signPub = (await api.signingPublicFromSeed(seed)).publicKey;
        let deviceId: number;
        try {
            const { data } = await http.post<{ deviceId: number }>('/devices', {
                bundle: b64(buildDeviceBundle(signPub, device)),
                deviceName: deps.userAgent.slice(0, 200),
            });
            deviceId = data.deviceId;
        } catch (e) {
            return httpStatus(e) === 409 ? { kind: 'error', reason: 'device_limit' } : NETWORK;
        }
        if (!Number.isSafeInteger(deviceId) || deviceId <= 0) return NETWORK;
        device.deviceId = deviceId;
        await store.saveAccountKeys(userId, accountKeys.slice());
        await store.saveDeviceKeys(userId, device);
        const ring = await store.loadRing(userId);
        if (!ring) return NETWORK;
        return { kind: 'ready', ring, device, identitySignPub: signPub };
    } finally {
        seed.fill(0);
        accountKeys.fill(0);
    }
}

/**
 * First device of a new account: generates the identity and HK_1 and shows the Recovery
 * Key. `commit` checks the retyped key, uploads the Recovery blob (create-only) and sets
 * the device up. `'taken'`: another device set up the account first; everything generated
 * here is wiped and the caller re-runs `bootstrap` (→ needs-keys).
 */
export async function createAccountKeys(deps: AccountDeps): Promise<{
    recoveryKey: string;
    commit(retyped: string): Promise<AccountState | 'mismatch' | 'taken'>;
}> {
    const { api } = deps;
    const sign = (await api.generateSigningKeypair()).keypair;
    const dh = (await api.generateKeyAgreementKeypair()).keypair;
    const identitySecret = new Uint8Array(64);
    identitySecret.set(sign.slice(0, 32), 0);
    identitySecret.set(dh.slice(0, 32), 32);
    sign.fill(0);
    dh.fill(0);
    const hk = crypto.getRandomValues(new Uint8Array(HISTORY_KEY_LEN));
    let accountKeys: Uint8Array;
    try {
        accountKeys = await buildAccountKeys(api, identitySecret, [{ version: 1, key: hk }]);
    } finally {
        identitySecret.fill(0);
        hk.fill(0);
    }
    const recoveryKey = await newRecoveryKey(api);

    return {
        recoveryKey,
        async commit(retyped) {
            if ((await normalizeRecoveryKey(api, retyped)) !== recoveryKey) return 'mismatch';
            const blob = await sealRecoveryBlob(api, recoveryKey, deps.userId, accountKeys.slice());
            try {
                const signed = await identitySign(api, accountKeys, rkCreateMessage(deps.userId, blob));
                await deps.http.put('/keys/recovery-blob', { blob, ...signed });
            } catch (e) {
                if (httpStatus(e) !== 409) return NETWORK;
                accountKeys.fill(0);
                await deps.store.forget(deps.userId);
                return 'taken';
            }
            return install(deps, accountKeys);
        },
    };
}

/** Unlocks the account keys from the server's Recovery blob with the user's Recovery Key. */
export async function unlockWithRecoveryKey(deps: AccountDeps, input: string): Promise<AccountState | 'bad_key' | 'typo'> {
    const rk = await normalizeRecoveryKey(deps.api, input);
    if (!rk) return 'typo';
    let blob: string | null;
    try {
        blob = (await deps.http.get<{ blob: string | null }>('/keys/recovery-blob')).data.blob;
    } catch {
        return NETWORK;
    }
    if (!blob) return 'bad_key';
    const accountKeys = await openRecoveryBlob(deps.api, rk, deps.userId, blob);
    if (!accountKeys) return 'bad_key';
    return install(deps, accountKeys);
}

/** Account keys received from an approving device (lib/v4/approval.ts). */
export async function completeApproval(deps: AccountDeps, accountKeys: Uint8Array): Promise<AccountState> {
    return install(deps, accountKeys);
}

/** "Log out and forget this device": device row, local keys, caches, session. */
export async function forgetThisDevice(deps: AccountDeps): Promise<void> {
    const { http, store, userId } = deps;
    let device: DeviceKeys | null = null;
    try {
        device = await store.loadDeviceKeys(userId);
    } catch {
        device = null;
    }
    if (device && device.deviceId > 0) {
        // Gone already (404) or unreachable: the local wipe below still happens.
        // Only this browser is forgotten: the account's other sessions stay (owner decision, S3).
        await http.delete(`/devices/${device.deviceId}?endOtherSessions=false`).catch(() => undefined);
    }
    device?.dhSecret.fill(0);
    device?.spkSecret.fill(0);
    await store.forget(userId);
    await deps.clearLocalCaches?.();
    await http.post('/auth/logout').catch(() => undefined);
}

/**
 * Settings → new Recovery Key on a `ready` device: shows a new key; `commit` replaces the
 * server blob. The TOTP code (needed when 2FA is on) is given at commit time, so it is
 * fresh, and after `bad_2fa` the same key can be committed again with a new code.
 * The old key stops working.
 */
export async function replaceRecoveryKey(deps: AccountDeps): Promise<{
    recoveryKey: string;
    commit(retyped: string, twoFactorCode?: string): Promise<'ok' | 'mismatch' | 'bad_2fa' | 'network'>;
}> {
    const recoveryKey = await newRecoveryKey(deps.api);
    return {
        recoveryKey,
        async commit(retyped, twoFactorCode) {
            if ((await normalizeRecoveryKey(deps.api, retyped)) !== recoveryKey) return 'mismatch';
            const bytes = await deps.store.exportAccountKeys(deps.userId);
            if (!bytes) return 'network';
            try {
                const blob = await sealRecoveryBlob(deps.api, recoveryKey, deps.userId, bytes.slice());
                const current = (await deps.http.get<{ blob: string | null }>('/keys/recovery-blob')).data.blob;
                if (!current) return 'network';
                // QA S1: the identity key signs the replacement of exactly the blob read now.
                const { sig } = await identitySign(deps.api, bytes, rkReplaceMessage(deps.userId, current, blob));
                await deps.http.put('/keys/recovery-blob', { blob, replace: true, sig, twoFactorCode });
                return 'ok';
            } catch (e) {
                return httpStatus(e) === 401 ? 'bad_2fa' : 'network';
            } finally {
                bytes.fill(0);
            }
        },
    };
}
