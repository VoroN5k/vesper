// Maps worker RPC operations onto the WASM crypto module. Kept free of worker globals
// so tests can run it against the real WASM in Node (see src/test/wasm.ts).
import type * as wasmBindings from '../wasm/messenger_crypto_wasm';

type Wasm = typeof wasmBindings;
export type Payload = Record<string, unknown>;

function u8(v: unknown, name: string): Uint8Array {
    if (v instanceof Uint8Array) return v;
    throw new Error(`${name}: expected Uint8Array, got ${typeof v}`);
}

function u32s(v: unknown, name: string): Uint32Array {
    if (v instanceof Uint32Array) return v;
    throw new Error(`${name}: expected Uint32Array, got ${typeof v}`);
}

function str(v: unknown, name: string): string {
    if (typeof v === 'string') return v;
    throw new Error(`${name}: expected string, got ${typeof v}`);
}

function num(v: unknown, name: string): number {
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return v;
    throw new Error(`${name}: expected a non-negative safe integer`);
}

export function createDispatch(mod: Wasm) {
    return function dispatch(type: string, p: Payload): Record<string, unknown> {
        switch (type) {
            // --- Keys ---
            case 'generateKeyAgreementKeypair':
                return { keypair: mod.generateKeyAgreementKeypair() };
            case 'generateSigningKeypair':
                return { keypair: mod.generateSigningKeypair() };
            case 'keyAgreementPublicFromSecret':
                return { publicKey: mod.keyAgreementPublicFromSecret(u8(p.secret, 'secret')) };
            case 'signingPublicFromSeed':
                return { publicKey: mod.signingPublicFromSeed(u8(p.seed, 'seed')) };

            // --- Auth & Security ---
            case 'sign':
                return { sig: mod.sign(u8(p.seed, 'seed'), u8(p.message, 'message')) };
            case 'verifySignature':
                return { valid: mod.verifySignature(u8(p.pubKey, 'pubKey'), u8(p.message, 'message'), u8(p.sig, 'sig')) };

            // --- X3DH ---
            case 'x3dhSend':
                return { result: mod.x3dhSend(u8(p.ourIkDhSecret, 'ourIkDhSecret'), u8(p.bundleBytes, 'bundleBytes')) };
            case 'x3dhReceive':
                return {
                    sk: mod.x3dhReceive(
                        u8(p.ourIkDhSecret, 'ourIkDhSecret'),
                        u8(p.ourSpkSecret, 'ourSpkSecret'),
                        u8(p.ourOpkSecret, 'ourOpkSecret'),
                        u8(p.initMsgBytes, 'initMsgBytes'),
                    ),
                };

            // --- Double Ratchet ---
            case 'ratchetInitSender': {
                const s = mod.RatchetSession.initSender(u8(p.sk, 'sk'), u8(p.bobDhPub, 'bobDhPub'));
                try { return { sessionBytes: s.toBytes() }; } finally { s.free(); }
            }
            case 'ratchetInitReceiver': {
                const s = mod.RatchetSession.initReceiver(u8(p.sk, 'sk'), u8(p.ourDhSecret, 'ourDhSecret'));
                try { return { sessionBytes: s.toBytes() }; } finally { s.free(); }
            }
            case 'ratchetEncrypt': {
                const s = mod.RatchetSession.fromBytes(u8(p.sessionBytes, 'sessionBytes'));
                try {
                    const ciphertext = s.encrypt(u8(p.plaintext, 'plaintext'), u8(p.aad, 'aad'));
                    return { ciphertext, newSessionBytes: s.toBytes() };
                } finally { s.free(); }
            }
            case 'ratchetDecrypt': {
                const s = mod.RatchetSession.fromBytes(u8(p.sessionBytes, 'sessionBytes'));
                try {
                    const plaintext = s.decrypt(u8(p.data, 'data'), u8(p.aad, 'aad'));
                    return { plaintext, newSessionBytes: s.toBytes() };
                } finally { s.free(); }
            }

            // --- Groups ---
            case 'groupSenderGenerate': {
                const s = mod.GroupSenderSession.generate();
                try { return { senderBytes: s.toBytes(), distMsg: s.createDistributionMessage() }; } finally { s.free(); }
            }
            case 'groupSenderDistMsg': {
                const s = mod.GroupSenderSession.fromBytes(u8(p.senderBytes, 'senderBytes'));
                try { return { distMsg: s.createDistributionMessage() }; } finally { s.free(); }
            }
            case 'groupReceiverFromDist': {
                const s = mod.GroupReceiverSession.fromDistributionMessage(u8(p.distMsgBytes, 'distMsgBytes'));
                try { return { receiverBytes: s.toBytes() }; } finally { s.free(); }
            }

            // --- v4 messages (M2) ---
            case 'v4GenerateMessageKey':
                return { mk: mod.v4GenerateMessageKey() };
            case 'v4GenerateClientMsgId':
                return { clientMsgId: mod.v4GenerateClientMsgId() };
            case 'v4EncryptContent':
                return { ciphertext: mod.v4EncryptContent(u8(p.mk, 'mk'), u8(p.binding, 'binding'), u8(p.plaintext, 'plaintext')) };
            case 'v4DecryptContent':
                return { plaintext: mod.v4DecryptContent(u8(p.mk, 'mk'), u8(p.binding, 'binding'), u8(p.data, 'data')) };
            case 'v4ContentHash':
                return { hash: mod.v4ContentHash(u8(p.data, 'data')) };
            case 'groupSenderEncryptBound': {
                const s = mod.GroupSenderSession.fromBytes(u8(p.senderBytes, 'senderBytes'));
                try {
                    const ciphertext = s.encryptBound(
                        u8(p.plaintext, 'plaintext'), u8(p.binding, 'binding'), u8(p.contentHash, 'contentHash'),
                    );
                    return { ciphertext, newSenderBytes: s.toBytes() };
                } finally { s.free(); }
            }
            case 'groupReceiverDecryptBound': {
                const s = mod.GroupReceiverSession.fromBytes(u8(p.receiverBytes, 'receiverBytes'));
                try {
                    const plaintext = s.decryptBound(
                        u8(p.data, 'data'), u8(p.binding, 'binding'), u8(p.contentHash, 'contentHash'),
                    );
                    return { plaintext, newReceiverBytes: s.toBytes() };
                } finally { s.free(); }
            }

            // --- Account keys and Recovery Key (M2) ---
            case 'accountKeysBuild':
                return {
                    accountKeys: mod.accountKeysBuild(
                        u8(p.identitySecret, 'identitySecret'), u32s(p.versions, 'versions'), u8(p.keys, 'keys'),
                    ),
                };
            case 'accountKeysValidate':
                return { valid: mod.accountKeysValidate(u8(p.bytes, 'bytes')) };
            case 'recoveryKeyGenerate':
                return { display: mod.recoveryKeyGenerate() };
            case 'recoveryKeyNormalize':
                return { display: mod.recoveryKeyNormalize(str(p.input, 'input')) };
            case 'recoverySeal':
                return {
                    blob: mod.recoverySeal(
                        str(p.recoveryKey, 'recoveryKey'), num(p.userId, 'userId'), u8(p.accountKeys, 'accountKeys'),
                    ),
                };
            case 'recoveryOpen':
                return {
                    accountKeys: mod.recoveryOpen(
                        str(p.recoveryKey, 'recoveryKey'), num(p.userId, 'userId'), u8(p.blob, 'blob'),
                    ),
                };

            // --- Device approval (M2) ---
            case 'approvalGenerateKeypair':
                return { keypair: mod.approvalGenerateKeypair() };
            case 'approvalPublicKey':
                return { publicKey: mod.approvalPublicKey(u8(p.keypair, 'keypair')) };
            case 'approvalGenerateOtp':
                return { otp: mod.approvalGenerateOtp() };
            case 'approvalCodeEncode':
                return { code: mod.approvalCodeEncode(u8(p.otp, 'otp')) };
            case 'approvalCodeDecode':
                return { otp: mod.approvalCodeDecode(str(p.code, 'code')) };
            case 'approvalSeal':
                return {
                    payload: mod.approvalSeal(
                        u8(p.keypair, 'keypair'), u8(p.newDevicePub, 'newDevicePub'), u8(p.otp, 'otp'),
                        u8(p.approvalId, 'approvalId'), num(p.userId, 'userId'), u8(p.accountKeys, 'accountKeys'),
                    ),
                };
            case 'approvalOpen':
                return {
                    accountKeys: mod.approvalOpen(
                        u8(p.keypair, 'keypair'), u8(p.approverPub, 'approverPub'), u8(p.otp, 'otp'),
                        u8(p.approvalId, 'approvalId'), num(p.userId, 'userId'), u8(p.payload, 'payload'),
                    ),
                };

            default:
                throw new Error(`Unknown crypto operation: ${type}`);
        }
    };
}
