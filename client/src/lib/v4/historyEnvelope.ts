// History-key envelope (M2 design §7): a message key wrapped under one user's history
// key so any of that user's devices can read the message from the server.
//
//   envelope = hk_version(4 BE) ‖ nonce(12) ‖ AES-256-GCM(HK_v, mk,
//              aad = "vesper-hk1" ‖ hk_version(4 BE) ‖ userId(8 BE) ‖ clientMsgId(16) ‖ editSeq(4 BE)
//                    ‖ contentHash(32))
//
// contentHash (v4ContentHash of the stored content) ties the key to the exact content, so a
// recipient who knows mk cannot pair it with other content on the owner's devices.
//
// Runs in WebCrypto with a non-extractable key (CLAUDE.md §2.4 allows WebCrypto for key
// wrapping). Standard base64 on the wire.
import { clientMsgIdBytes } from './binding';
import { b64, be32, be64, concat, unb64, utf8 } from './encoding';

export interface MessageRef {
    clientMsgId: string;
    editSeq: number;
    /** 32 bytes: v4ContentHash of the stored content bytes. */
    contentHash: Uint8Array;
}

const AAD_PREFIX = utf8('vesper-hk1');
const MK_LEN = 32;
const NONCE_LEN = 12;
const TAG_LEN = 16;
const ENVELOPE_LEN = 4 + NONCE_LEN + MK_LEN + TAG_LEN;

function aad(version: number, userId: number, ref: MessageRef): Uint8Array<ArrayBuffer> {
    if (ref.contentHash.length !== 32) throw new RangeError('contentHash must be 32 bytes');
    return concat(
        AAD_PREFIX, be32(version), be64(userId), clientMsgIdBytes(ref.clientMsgId), be32(ref.editSeq), ref.contentHash,
    ) as Uint8Array<ArrayBuffer>;
}

/** Imports a raw history key as a non-extractable AES-GCM key and wipes `raw`. */
export async function importHistoryKey(raw: Uint8Array): Promise<CryptoKey> {
    try {
        if (raw.length !== 32) throw new Error('history key must be 32 bytes');
        return await crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'AES-GCM', false, ['encrypt', 'decrypt']);
    } finally {
        raw.fill(0);
    }
}

export async function wrapMessageKey(
    hk: CryptoKey, version: number, userId: number, ref: MessageRef, mk: Uint8Array,
): Promise<string> {
    if (mk.length !== MK_LEN) throw new Error('message key must be 32 bytes');
    const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN));
    const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: nonce, additionalData: aad(version, userId, ref) },
        hk,
        mk as Uint8Array<ArrayBuffer>,
    );
    return b64(concat(be32(version), nonce, new Uint8Array(ct)));
}

/** The message key, or null for any mismatch (version, user, message, tampering). */
export async function unwrapMessageKey(
    ring: ReadonlyMap<number, CryptoKey>, userId: number, ref: MessageRef, envelope: string,
): Promise<Uint8Array | null> {
    const bytes = unb64(envelope);
    if (!bytes || bytes.length !== ENVELOPE_LEN) return null;
    const version = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
    const hk = ring.get(version);
    if (!hk) return null;
    try {
        // aad() throws on a malformed ref; that is a null result like any other mismatch.
        const mk = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: bytes.slice(4, 4 + NONCE_LEN), additionalData: aad(version, userId, ref) },
            hk,
            bytes.slice(4 + NONCE_LEN),
        );
        return new Uint8Array(mk);
    } catch {
        return null;
    }
}
