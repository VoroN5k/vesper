// Per-device X3DH keys (M2 design §6): a device DH key and a signed prekey, signed by the
// account identity key so the server-held bundle can be checked against the identity.
// They never leave this device; at rest they are wrapped by the device KEK (keyRingStore).
import type { WasmApi } from '../cryptoWorkerClient';
import { concat, utf8 } from './encoding';

export interface DeviceKeys {
    /** Server id of this device; 0 until registered. */
    deviceId: number;
    dhSecret: Uint8Array;
    dhPub: Uint8Array;
    spkSecret: Uint8Array;
    spkPub: Uint8Array;
    /** Ed25519 signature of deviceSigningMessage(dhPub, spkPub) by the identity signing key. */
    spkSig: Uint8Array;
}

export const DEVICE_BUNDLE_LEN = 161;

const DEVICE_SIG_CTX = utf8('vesper-device1');

/**
 * What the account identity key signs for a device (QA S1 final review C1, same bytes as Rust
 * `x3dh::device_signing_message`): `"vesper-device1" ‖ dhPub ‖ spkPub`. Signing the DH key
 * too stops a bundle that splices another DH key onto a real device's SPK and signature.
 */
export function deviceSigningMessage(dhPub: Uint8Array, spkPub: Uint8Array): Uint8Array {
    return concat(DEVICE_SIG_CTX, dhPub, spkPub);
}

/** Fresh device keys; the SPK is signed with the identity signing seed. */
export async function generateDeviceKeys(
    api: Pick<WasmApi, 'generateKeyAgreementKeypair' | 'sign'>,
    identitySeed: Uint8Array,
): Promise<DeviceKeys> {
    const [dh, spk] = await Promise.all([api.generateKeyAgreementKeypair(), api.generateKeyAgreementKeypair()]);
    const keys: DeviceKeys = {
        deviceId: 0,
        dhSecret: dh.keypair.slice(0, 32),
        dhPub: dh.keypair.slice(32, 64),
        spkSecret: spk.keypair.slice(0, 32),
        spkPub: spk.keypair.slice(32, 64),
        spkSig: new Uint8Array(0),
    };
    dh.keypair.fill(0);
    spk.keypair.fill(0);
    keys.spkSig = (await api.sign(identitySeed, deviceSigningMessage(keys.dhPub, keys.spkPub))).sig;
    return keys;
}

/** `ikSignPub(32) ‖ dhPub(32) ‖ spkPub(32) ‖ spkSig(64) ‖ 0x00` — the layout verifyKeyBundle checks. */
export function buildDeviceBundle(identitySignPub: Uint8Array, k: DeviceKeys): Uint8Array {
    if (identitySignPub.length !== 32 || k.dhPub.length !== 32 || k.spkPub.length !== 32 || k.spkSig.length !== 64) {
        throw new RangeError('invalid device key lengths');
    }
    const b = new Uint8Array(DEVICE_BUNDLE_LEN);
    b.set(identitySignPub, 0);
    b.set(k.dhPub, 32);
    b.set(k.spkPub, 64);
    b.set(k.spkSig, 96);
    b[160] = 0;
    return b;
}

export function wipeDeviceKeys(k: DeviceKeys): void {
    k.dhSecret.fill(0);
    k.spkSecret.fill(0);
}
