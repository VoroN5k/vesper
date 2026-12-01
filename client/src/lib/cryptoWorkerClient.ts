// Promise-based RPC client for the crypto Web Worker.
// One worker instance per session; all calls are queued until WASM is ready.

type Resp =
    | { id: string; ok: true; result: Record<string, unknown> }
    | { id: string; ok: false; error: string };

type Pending = {
    resolve: (r: Record<string, unknown>) => void;
    reject: (e: Error) => void;
};

let instance: Worker | null = null;
let readyPromise: Promise<void> | null = null;
let readyResolve!: () => void;
let readyReject!: (e: Error) => void;
let seq = 0;
const pending = new Map<string, Pending>();

function ensureWorker(): Worker {
    if (!instance) {
        readyPromise = new Promise<void>((res, rej) => {
            readyResolve = res;
            readyReject = rej;
        });

        const w = new Worker(
            new URL('../workers/crypto.worker.ts', import.meta.url),
            { type: 'module' },
        );

        const wasmUrl = `${window.location.origin}/wasm/messenger_crypto_wasm_bg.wasm`;

        w.onmessage = (ev: MessageEvent) => {
            const d = ev.data as { type?: string; error?: string } & Resp;
            if (d.type === '__ready__') { readyResolve(); return; }
            if (d.type === '__error__') { readyReject(new Error(d.error)); return; }
            const p = pending.get(d.id);
            if (!p) return;
            pending.delete(d.id);
            d.ok ? p.resolve(d.result) : p.reject(new Error((d as { error: string }).error));
        };
        w.onerror = (ev) => readyReject(new Error(ev.message));

        w.postMessage({ type: '__init__', wasmUrl });

        instance = w;
    }
    return instance;
}

async function call<T extends Record<string, unknown>>(
    type: string,
    payload: Record<string, unknown> = {},
): Promise<T> {
    const w = ensureWorker();
    await readyPromise;
    const id = String(++seq);
    return new Promise<T>((resolve, reject) => {
        pending.set(id, {
            resolve: (r) => resolve(r as T),
            reject,
        });
        w.postMessage({ id, type, payload });
    });
}

// Zero out a Uint8Array after use to limit key lifetime in JS heap.
export function zeroize(buf: Uint8Array): void {
    buf.fill(0);
}

/** Transport for one crypto operation: the worker in the app, a direct dispatch in tests. */
export type CryptoCall = <T extends Record<string, unknown>>(type: string, payload?: Record<string, unknown>) => Promise<T>;

/** Typed crypto API over any transport (tests pass `createDispatch(loadWasm())`). */
export function createWasmApi(call: CryptoCall) {
    return {
    // key generation
    generateKeyAgreementKeypair: () =>
        call<{ keypair: Uint8Array }>('generateKeyAgreementKeypair'),
    generateSigningKeypair: () =>
        call<{ keypair: Uint8Array }>('generateSigningKeypair'),
    keyAgreementPublicFromSecret: (secret: Uint8Array) =>
        call<{ publicKey: Uint8Array }>('keyAgreementPublicFromSecret', { secret }),
    signingPublicFromSeed: (seed: Uint8Array) =>
        call<{ publicKey: Uint8Array }>('signingPublicFromSeed', { seed }),

    // sign / verify
    sign: (seed: Uint8Array, message: Uint8Array) =>
        call<{ sig: Uint8Array }>('sign', { seed, message }),
    verifySignature: (pubKey: Uint8Array, message: Uint8Array, sig: Uint8Array) =>
        call<{ valid: boolean }>('verifySignature', { pubKey, message, sig }),

    // X3DH
    x3dhSend: (ourIkDhSecret: Uint8Array, bundleBytes: Uint8Array) =>
        call<{ result: Uint8Array }>('x3dhSend', { ourIkDhSecret, bundleBytes }),
    x3dhReceive: (
        ourIkDhSecret: Uint8Array,
        ourSpkSecret: Uint8Array,
        ourOpkSecret: Uint8Array,
        initMsgBytes: Uint8Array,
    ) => call<{ sk: Uint8Array }>('x3dhReceive', { ourIkDhSecret, ourSpkSecret, ourOpkSecret, initMsgBytes }),

    // Double Ratchet
    ratchetInitSender: (sk: Uint8Array, bobDhPub: Uint8Array) =>
        call<{ sessionBytes: Uint8Array }>('ratchetInitSender', { sk, bobDhPub }),
    ratchetInitReceiver: (sk: Uint8Array, ourDhSecret: Uint8Array) =>
        call<{ sessionBytes: Uint8Array }>('ratchetInitReceiver', { sk, ourDhSecret }),
    ratchetEncrypt: (sessionBytes: Uint8Array, plaintext: Uint8Array, aad: Uint8Array) =>
        call<{ ciphertext: Uint8Array; newSessionBytes: Uint8Array }>('ratchetEncrypt', { sessionBytes, plaintext, aad }),
    ratchetDecrypt: (sessionBytes: Uint8Array, data: Uint8Array, aad: Uint8Array) =>
        call<{ plaintext: Uint8Array; newSessionBytes: Uint8Array }>('ratchetDecrypt', { sessionBytes, data, aad }),

    // Group sender
    groupSenderGenerate: () =>
        call<{ senderBytes: Uint8Array; distMsg: Uint8Array }>('groupSenderGenerate'),
    groupSenderDistMsg: (senderBytes: Uint8Array) =>
        call<{ distMsg: Uint8Array }>('groupSenderDistMsg', { senderBytes }),

    // ── v4 messages (M2) ── binding = 44-byte MessageBinding (lib/v4/binding.ts)
    v4GenerateMessageKey: () =>
        call<{ mk: Uint8Array }>('v4GenerateMessageKey'),
    v4GenerateClientMsgId: () =>
        call<{ clientMsgId: Uint8Array }>('v4GenerateClientMsgId'),
    v4EncryptContent: (mk: Uint8Array, binding: Uint8Array, plaintext: Uint8Array) =>
        call<{ ciphertext: Uint8Array }>('v4EncryptContent', { mk, binding, plaintext }),
    v4DecryptContent: (mk: Uint8Array, binding: Uint8Array, data: Uint8Array) =>
        call<{ plaintext: Uint8Array }>('v4DecryptContent', { mk, binding, data }),
    /** SHA-256("vesper-v4-content" ‖ data) of the stored content bytes; bound into every v4 key path. */
    v4ContentHash: (data: Uint8Array) =>
        call<{ hash: Uint8Array }>('v4ContentHash', { data }),
    groupSenderEncryptBound: (senderBytes: Uint8Array, plaintext: Uint8Array, binding: Uint8Array, contentHash: Uint8Array) =>
        call<{ ciphertext: Uint8Array; newSenderBytes: Uint8Array }>('groupSenderEncryptBound', { senderBytes, plaintext, binding, contentHash }),
    groupReceiverDecryptBound: (receiverBytes: Uint8Array, data: Uint8Array, binding: Uint8Array, contentHash: Uint8Array) =>
        call<{ plaintext: Uint8Array; newReceiverBytes: Uint8Array }>('groupReceiverDecryptBound', { receiverBytes, data, binding, contentHash }),

    // ── Account keys and Recovery Key (M2) ──
    accountKeysBuild: (identitySecret: Uint8Array, versions: Uint32Array, keys: Uint8Array) =>
        call<{ accountKeys: Uint8Array }>('accountKeysBuild', { identitySecret, versions, keys }),
    accountKeysValidate: (bytes: Uint8Array) =>
        call<{ valid: boolean }>('accountKeysValidate', { bytes }),
    recoveryKeyGenerate: () =>
        call<{ display: string }>('recoveryKeyGenerate'),
    recoveryKeyNormalize: (input: string) =>
        call<{ display: string }>('recoveryKeyNormalize', { input }),
    recoverySeal: (recoveryKey: string, userId: number, accountKeys: Uint8Array) =>
        call<{ blob: Uint8Array }>('recoverySeal', { recoveryKey, userId, accountKeys }),
    recoveryOpen: (recoveryKey: string, userId: number, blob: Uint8Array) =>
        call<{ accountKeys: Uint8Array }>('recoveryOpen', { recoveryKey, userId, blob }),

    // ── Device approval (M2) ── keypair = secret(32) ‖ public(32); OTP never goes to the server
    approvalGenerateKeypair: () =>
        call<{ keypair: Uint8Array }>('approvalGenerateKeypair'),
    approvalPublicKey: (keypair: Uint8Array) =>
        call<{ publicKey: Uint8Array }>('approvalPublicKey', { keypair }),
    approvalGenerateOtp: () =>
        call<{ otp: Uint8Array }>('approvalGenerateOtp'),
    approvalCodeEncode: (otp: Uint8Array) =>
        call<{ code: string }>('approvalCodeEncode', { otp }),
    approvalCodeDecode: (code: string) =>
        call<{ otp: Uint8Array }>('approvalCodeDecode', { code }),
    approvalSeal: (keypair: Uint8Array, newDevicePub: Uint8Array, otp: Uint8Array, approvalId: Uint8Array, userId: number, accountKeys: Uint8Array) =>
        call<{ payload: Uint8Array }>('approvalSeal', { keypair, newDevicePub, otp, approvalId, userId, accountKeys }),
    approvalOpen: (keypair: Uint8Array, approverPub: Uint8Array, otp: Uint8Array, approvalId: Uint8Array, userId: number, payload: Uint8Array) =>
        call<{ accountKeys: Uint8Array }>('approvalOpen', { keypair, approverPub, otp, approvalId, userId, payload }),

    // Group receiver
    groupReceiverFromDist: (distMsgBytes: Uint8Array) =>
        call<{ receiverBytes: Uint8Array }>('groupReceiverFromDist', { distMsgBytes }),

    };
}

export type WasmApi = ReturnType<typeof createWasmApi>;

/** The app's crypto API, backed by the Web Worker. */
export const wasm: WasmApi = createWasmApi(call);
