// v4 message encryption and decryption (M2 design §7). Pure orchestration: the WASM API,
// the per-device Double Ratchet and the key ring are injected, so this module is tested
// with the real WASM and WebCrypto.
//
// Every key path is bound to the message binding AND to the content hash
// (v4ContentHash = SHA-256("vesper-v4-content" ‖ stored content bytes)): recipients learn
// mk, so without the hash a recipient plus the server could pair mk with other content.
import type { WasmApi } from '../cryptoWorkerClient';
import { type Binding, bindingBytes } from './binding';
import { b64, be64, concat, unb64, utf8 } from './encoding';
import { unwrapMessageKey, wrapMessageKey } from './historyEnvelope';
import { decodePayload, encodePayload, type V4Payload } from './payload';

export interface V4Ring {
    /** Owner of the ring (whose history envelopes these keys open). */
    userId: number;
    current: number;
    keys: ReadonlyMap<number, CryptoKey>;
}

export interface V4Deps {
    wasm: Pick<WasmApi, 'v4GenerateMessageKey' | 'v4EncryptContent' | 'v4DecryptContent' | 'v4ContentHash'
        | 'groupSenderEncryptBound' | 'groupReceiverDecryptBound'>;
    /** Per-device Double Ratchet encrypt of `plaintext` with `aad`; returns the envelope string. */
    drEncrypt(recipientDeviceId: number, plaintext: Uint8Array, aad: Uint8Array): Promise<string>;
    /**
     * Inverse of drEncrypt; null when the envelope does not open. Two-phase: the caller
     * must not persist the advanced ratchet until `commit` is called, which decryptMessage
     * does only after the content and payload verify (a server pairing a valid envelope
     * with bad content must not use up the message key).
     */
    drDecrypt(senderDeviceId: number, envelope: string, aad: Uint8Array, senderUserId: number):
        Promise<{ mk: Uint8Array; commit(): Promise<void> } | { fail: string } | null>;
    ring: V4Ring;
}

export const CONTENT_PREFIX = 'v4:';
const DM_AAD = utf8('vesper-v4dm');
const GROUP_DIST_AAD = utf8('vesper-v4gk');

/** DR envelope AAD for a direct message: binds the envelope to this message version and content. */
export function dmEnvelopeAad(b: Binding, contentHash: Uint8Array): Uint8Array {
    if (contentHash.length !== 32) throw new RangeError('contentHash must be 32 bytes');
    return concat(DM_AAD, bindingBytes(b), contentHash);
}

/** DR envelope AAD for a sender-key distribution in a group. */
export function groupDistributionAad(conversationId: number, senderDeviceId: number, recipientDeviceId: number): Uint8Array {
    return concat(GROUP_DIST_AAD, be64(conversationId), be64(senderDeviceId), be64(recipientDeviceId));
}

function currentKey(ring: V4Ring): CryptoKey {
    const hk = ring.keys.get(ring.current);
    if (!hk) throw new Error('current history key missing');
    return hk;
}

/** Encrypts the payload; returns the content string, its stored bytes' hash and the history envelope. */
async function sealContent(deps: V4Deps, b: Binding, mk: Uint8Array, payload: V4Payload) {
    const { ciphertext } = await deps.wasm.v4EncryptContent(mk, bindingBytes(b), encodePayload(payload));
    const { hash } = await deps.wasm.v4ContentHash(ciphertext);
    const historyEnvelope = await wrapMessageKey(
        currentKey(deps.ring), deps.ring.current, deps.ring.userId, { ...b, contentHash: hash }, mk,
    );
    return { content: CONTENT_PREFIX + b64(ciphertext), contentHash: hash, historyEnvelope };
}

export async function encryptDirect(deps: V4Deps, b: Binding, payload: V4Payload, recipientDeviceIds: number[]) {
    const { mk } = await deps.wasm.v4GenerateMessageKey();
    try {
        const { content, contentHash, historyEnvelope } = await sealContent(deps, b, mk, payload);
        const aad = dmEnvelopeAad(b, contentHash);
        const envelopes: Array<{ deviceId: number; ciphertext: string }> = [];
        const failedDevices: number[] = [];
        for (const deviceId of recipientDeviceIds) {
            try {
                envelopes.push({ deviceId, ciphertext: await deps.drEncrypt(deviceId, mk, aad) });
            } catch {
                failedDevices.push(deviceId);
            }
        }
        return { content, envelopes, historyEnvelope, failedDevices };
    } finally {
        mk.fill(0);
    }
}

export async function encryptGroup(deps: V4Deps, b: Binding, payload: V4Payload, sender: { senderBytes: Uint8Array }) {
    const { mk } = await deps.wasm.v4GenerateMessageKey();
    try {
        const { content, contentHash, historyEnvelope } = await sealContent(deps, b, mk, payload);
        const { ciphertext, newSenderBytes } = await deps.wasm.groupSenderEncryptBound(
            sender.senderBytes, mk, bindingBytes(b), contentHash,
        );
        return { content, groupKeyMessage: b64(ciphertext), historyEnvelope, newSenderBytes };
    } finally {
        mk.fill(0);
    }
}

export interface IncomingV4 {
    content: string;
    binding: Binding;
    /** The reader's own history envelope (from the server), if any. */
    historyEnvelope: string | null;
    /** This device's DR envelope (direct chats). */
    envelope?: string;
    /** The sender-key message carrying mk (groups) and this device's receiver state for the sender. */
    groupKeyMessage?: string;
    receiver?: { receiverBytes: Uint8Array };
}

export type DecryptResult =
    | { ok: true; payload: V4Payload; mk: Uint8Array; source: 'history' | 'device' | 'group'; newReceiverBytes?: Uint8Array }
    /** `drFailure`: why this device's DR envelope did not open, when there was one (plan 5c review). */
    | { ok: false; reason: 'no_key' | 'bad_content' | 'bad_payload'; drFailure?: string };

type KeySource = {
    mk: Uint8Array;
    source: 'history' | 'device' | 'group';
    newReceiverBytes?: Uint8Array;
    commit?: () => Promise<void>;
};

async function findMessageKey(
    deps: V4Deps, msg: IncomingV4, bind: Uint8Array, contentHash: Uint8Array, out: { drFailure?: string },
): Promise<KeySource | null> {
    if (msg.envelope) {
        const aad = dmEnvelopeAad(msg.binding, contentHash);
        const opened = await deps.drDecrypt(msg.binding.senderDeviceId, msg.envelope, aad, msg.binding.senderUserId).catch(() => null);
        if (opened && 'mk' in opened && opened.mk.length === 32) return { mk: opened.mk, source: 'device', commit: opened.commit };
        if (opened && 'mk' in opened) opened.mk.fill(0);
        out.drFailure = opened && 'fail' in opened ? opened.fail : 'failed';
    }
    if (msg.groupKeyMessage && msg.receiver) {
        const data = unb64(msg.groupKeyMessage);
        if (data) {
            try {
                const r = await deps.wasm.groupReceiverDecryptBound(msg.receiver.receiverBytes, data, bind, contentHash);
                return { mk: r.plaintext, source: 'group', newReceiverBytes: r.newReceiverBytes };
            } catch {
                // fall through: no key from this source
            }
        }
    }
    // Fallback (plan 5a): own messages from other devices, new devices, consumed or failed
    // device keys. Reading the device/group key first keeps those chains in step.
    if (msg.historyEnvelope) {
        const mk = await unwrapMessageKey(deps.ring.keys, deps.ring.userId, { ...msg.binding, contentHash }, msg.historyEnvelope);
        if (mk) return { mk, source: 'history' };
    }
    return null;
}

/**
 * Decrypts a v4 message: content shape → device envelope / group key message → own history
 * envelope (fallback) → content → payload. On success the caller owns `mk` (to write a missing
 * history envelope) and must wipe it; `newReceiverBytes` must be persisted only on
 * success, and the DR session is committed only on success.
 *
 * Caller contracts (plan 5): `historyEnvelope` must be the reader's own (server-filtered);
 * `receiver` must be this device's receiver state for `binding.senderDeviceId`, and that
 * device must belong to `binding.senderUserId` (verified in M4). Wiping here clears only
 * the main-thread copies; the worker's clones are not wiped.
 */
export async function decryptMessage(deps: V4Deps, msg: IncomingV4): Promise<DecryptResult> {
    let bind: Uint8Array;
    try {
        bind = bindingBytes(msg.binding);
    } catch {
        return { ok: false, reason: 'bad_content' };
    }
    const data = msg.content.startsWith(CONTENT_PREFIX) ? unb64(msg.content.slice(CONTENT_PREFIX.length)) : null;
    if (!data) return { ok: false, reason: 'bad_content' };
    const { hash: contentHash } = await deps.wasm.v4ContentHash(data);

    const out: { drFailure?: string } = {};
    const key = await findMessageKey(deps, msg, bind, contentHash, out);
    if (!key) return { ok: false, reason: 'no_key', ...(out.drFailure ? { drFailure: out.drFailure } : {}) };

    let plaintext: Uint8Array;
    try {
        plaintext = (await deps.wasm.v4DecryptContent(key.mk, bind, data)).plaintext;
    } catch {
        key.mk.fill(0);
        return { ok: false, reason: 'bad_content' };
    }
    const decoded = decodePayload(plaintext);
    plaintext.fill(0);
    if (!decoded.ok) {
        key.mk.fill(0);
        return { ok: false, reason: 'bad_payload' };
    }
    const { commit, ...rest } = key;
    await commit?.();
    return { ok: true, payload: decoded.payload, ...rest };
}
