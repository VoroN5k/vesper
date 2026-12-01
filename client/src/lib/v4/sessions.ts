// Double Ratchet sessions between this device and each peer device (M2 design §7, plan 5a).
//
// Envelope: b64(flags(1) ‖ [init(65)] ‖ DR wire), flags & 0x01 ⇒ init present, where
// init = ik_dh_pub(32) ‖ ek_pub(32) ‖ opk_used(1) from X3DH. The initiator repeats init on
// every message until it has decrypted one message from the peer on that session, so a
// lost first message does not break the session. If both devices initiate at once, the
// lower device id keeps the initiator role (design §10.3); the other side adopts it.
// Every operation on a peer runs under one lock; decrypt is two-phase (the advanced state
// is saved only by `commit`, after the caller verified content and payload).
import type { WasmApi } from '../cryptoWorkerClient';
import { cacheDelete, cacheGet, cachePut } from '../cryptoDb';
import { DEVICE_BUNDLE_LEN, deviceSigningMessage, type DeviceKeys } from './deviceKeys';
import { b64, concat, unb64 } from './encoding';
import { KeyedLock, type LockManagerLike } from './lock';

export interface SessionRecord {
    v: 1;
    session: Uint8Array;
    /** Our 65-byte X3DH init while the peer has not answered on this session. */
    pendingInit: Uint8Array | null;
    /**
     * Ephemeral keys (ek_pub) of peer inits we built a session from or rejected. An init whose
     * ek is listed is a re-read of an old message, never a restart: it must not rebuild.
     */
    seenInitEks: Uint8Array[];
    /**
     * The subset of seenInitEks rejected only by the lower-id rule (plan 5c): a key-repair
     * answer may still adopt one of these (`adoptInit`), never an init a session was built from.
     */
    rejectedInitEks?: Uint8Array[];
}

export interface SessionStore {
    load(key: string): Promise<SessionRecord | null>;
    save(key: string, r: SessionRecord): Promise<void>;
    delete(key: string): Promise<void>;
    /** Side records that outlive a session: identity pins and reset limits (plan 5c review). */
    getMeta(key: string): Promise<unknown>;
    putMeta(key: string, value: unknown): Promise<void>;
}

/**
 * Trust-on-first-use pin of a peer device's identity (plan 5c review, C1): the account
 * signing key and the device's X25519 identity key from its bundle, or only the X25519 key
 * when it was first seen in an X3DH init. A bundle or init that differs is refused.
 */
export interface IdentityPin { v: 1; sign?: Uint8Array; dh: Uint8Array }

/** Why an envelope did not open (plan 5c review, I1): only some of these mean a broken session. */
export type DecryptFailure = 'malformed' | 'seen' | 'rejected' | 'no_session' | 'failed' | 'identity';

export class IdentityChangedError extends Error {
    constructor(readonly peer: number) { super(`identity of device ${peer} changed; refusing a new session`); }
}

type SessionApi = Pick<WasmApi, 'x3dhSend' | 'x3dhReceive' | 'ratchetInitSender' | 'ratchetInitReceiver'
    | 'ratchetEncrypt' | 'ratchetDecrypt' | 'verifySignature'>;

export interface SessionDeps {
    api: SessionApi;
    store: SessionStore;
    me: DeviceKeys;
    bundleOf(deviceId: number): Promise<Uint8Array | null>;
    /**
     * QA S1: whether a new session from `peerDeviceId` may be adopted — the device belongs to
     * `senderUserId`, carries that user's pinned identity key and has `initDh` as its identity
     * DH key. Production refuses when `senderUserId` is unknown.
     */
    verifyPeer(peerDeviceId: number, senderUserId: number | undefined, initDh: Uint8Array): Promise<boolean>;
    /** Cross-tab lock manager (navigator.locks in the browser); omitted in tests. */
    locks?: LockManagerLike;
    now?: () => number;
}

/** `senderUserId`: the user the envelope claims to come from (message binding / distribution row). */
export interface DecryptOptions { adoptInit?: boolean; senderUserId?: number }

const INIT_FLAG = 0x01;
const INIT_LEN = 65;
const NO_OPK = new Uint8Array(0);
const EK_START = 32;
const EK_END = 64;
const MAX_SEEN_EKS = 16;
/** Session resets and repair restarts: at most one per peer device per 10 minutes (plan 5c §7.3). */
const RESET_INTERVAL_MS = 10 * 60 * 1000;

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export function memorySessionStore(): SessionStore {
    const m = new Map<string, SessionRecord>();
    const meta = new Map<string, unknown>();
    return {
        load: async (k) => m.get(k) ?? null,
        save: async (k, r) => { m.set(k, r); },
        delete: async (k) => { m.delete(k); },
        getMeta: async (k) => meta.get(k) ?? null,
        putMeta: async (k, v) => { meta.set(k, v); },
    };
}

/** IndexedDB-backed store (`vesper-cache-v4` / `ratchet`); malformed records read as absent. */
export function idbSessionStore(): SessionStore {
    return {
        load: async (k) => {
            const r = await cacheGet<SessionRecord>('ratchet', k);
            const ok = r && r.v === 1 && r.session instanceof Uint8Array
                && (r.pendingInit === null || (r.pendingInit instanceof Uint8Array && r.pendingInit.length === INIT_LEN))
                && Array.isArray(r.seenInitEks) && r.seenInitEks.every((e) => e instanceof Uint8Array && e.length === 32)
                && (r.rejectedInitEks === undefined
                    || (Array.isArray(r.rejectedInitEks) && r.rejectedInitEks.every((e) => e instanceof Uint8Array && e.length === 32)));
            return ok ? r : null;
        },
        save: (k, r) => cachePut('ratchet', k, r),
        delete: (k) => cacheDelete('ratchet', k),
        getMeta: (k) => cacheGet<unknown>('ratchet', k),
        putMeta: (k, v) => cachePut('ratchet', k, v),
    };
}

const isKey = (x: unknown): x is Uint8Array => x instanceof Uint8Array && x.length === 32;

function asPin(r: unknown): IdentityPin | null {
    const p = r as Partial<IdentityPin> | null;
    return p && p.v === 1 && isKey(p.dh) && (p.sign === undefined || isKey(p.sign)) ? { v: 1, dh: p.dh, ...(p.sign ? { sign: p.sign } : {}) } : null;
}

export class DeviceSessions {
    private readonly lock: KeyedLock<number>;
    private readonly now: () => number;

    constructor(private readonly deps: SessionDeps) {
        this.now = deps.now ?? Date.now;
        // Shared with other tabs of this browser through Web Locks (they share IndexedDB).
        this.lock = new KeyedLock<number>(`vesper-dr-${deps.me.deviceId}`, deps.locks);
    }

    private key(peer: number): string {
        return `s:${this.deps.me.deviceId}:${peer}`;
    }

    private async save(peer: number, r: SessionRecord): Promise<void> {
        await this.deps.store.save(this.key(peer), r);
    }

    private pinKey(peer: number): string {
        return `pin:${this.deps.me.deviceId}:${peer}`;
    }

    private async loadPin(peer: number): Promise<IdentityPin | null> {
        return asPin(await this.deps.store.getMeta(this.pinKey(peer)).catch(() => null));
    }

    /**
     * Checks a peer identity against its pin and pins what is new (TOFU). `sign` is known only
     * from a bundle; an init carries only the X25519 identity key. Throws on a mismatch.
     */
    private async checkPin(peer: number, dh: Uint8Array, sign?: Uint8Array): Promise<void> {
        const pin = await this.loadPin(peer);
        if (pin && (!sameBytes(pin.dh, dh) || (sign && pin.sign && !sameBytes(pin.sign, sign)))) {
            throw new IdentityChangedError(peer);
        }
        if (!pin || (sign && !pin.sign)) {
            await this.deps.store.putMeta(this.pinKey(peer), { v: 1, dh, ...(sign ? { sign } : pin?.sign ? { sign: pin.sign } : {}) });
        }
    }

    /** The bundle's identity key signed its DH key and SPK (QA S1 C1, `deviceSigningMessage`). */
    private async bundleSigned(bundle: Uint8Array): Promise<boolean> {
        if (bundle.length !== DEVICE_BUNDLE_LEN) return false;
        const message = deviceSigningMessage(bundle.slice(32, 64), bundle.slice(64, 96));
        const { valid } = await this.deps.api.verifySignature(bundle.slice(0, 32), message, bundle.slice(96, 160));
        return valid;
    }

    /** X3DH to the peer's (verified, pinned) bundle; returns a fresh initiator record. */
    private async initiate(peer: number): Promise<SessionRecord> {
        const bundle = await this.deps.bundleOf(peer);
        if (!bundle || bundle.length !== DEVICE_BUNDLE_LEN) throw new Error('no valid bundle for device');
        if (!(await this.bundleSigned(bundle))) throw new Error('bundle signature does not verify');
        await this.checkPin(peer, bundle.slice(32, 64), bundle.slice(0, 32));
        const { result } = await this.deps.api.x3dhSend(this.deps.me.dhSecret, bundle);
        const sk = result.slice(0, 32);
        const init = result.slice(32, 32 + INIT_LEN);
        result.fill(0);
        try {
            const { sessionBytes } = await this.deps.api.ratchetInitSender(sk, bundle.slice(64, 96));
            return { v: 1, session: sessionBytes, pendingInit: init, seenInitEks: [] };
        } finally {
            sk.fill(0);
        }
    }

    /** Whether a reset / restart of `peer` is allowed now (limits persist across reloads and tabs). */
    private async allowed(kind: 'broken' | 'restart', peer: number): Promise<boolean> {
        const last = await this.deps.store.getMeta(`lim:${kind}:${this.deps.me.deviceId}:${peer}`).catch(() => null);
        return typeof last !== 'number' || this.now() - last >= RESET_INTERVAL_MS;
    }

    private async take(kind: 'broken' | 'restart', peer: number): Promise<void> {
        await this.deps.store.putMeta(`lim:${kind}:${this.deps.me.deviceId}:${peer}`, this.now());
    }

    /**
     * Forgets the session with `peer` after a message from it could not be opened at all
     * (plan 5c §7.3): the next encrypt starts a fresh X3DH. False when limited.
     */
    markBroken(peer: number): Promise<boolean> {
        return this.lock.run(peer, async () => {
            if (!await this.allowed('broken', peer)) return false;
            await this.take('broken', peer);
            await this.deps.store.delete(this.key(peer));
            return true;
        });
    }

    /**
     * Replaces the session with `peer` by a fresh initiator one, so the next envelope carries
     * an init the peer can open without any state (key repair answers, §7.4). False when
     * limited; the existing session is then used. Throws (and keeps the slot) when the
     * bundle cannot be fetched or its identity differs from the pin.
     */
    restart(peer: number): Promise<boolean> {
        return this.lock.run(peer, async () => {
            if (!await this.allowed('restart', peer)) return false;
            const rec = await this.initiate(peer);
            await this.take('restart', peer);
            await this.save(peer, rec);
            return true;
        });
    }

    /** V4Deps.drEncrypt */
    encrypt(peer: number, plaintext: Uint8Array, aad: Uint8Array): Promise<string> {
        return this.lock.run(peer, async () => {
            const rec = (await this.deps.store.load(this.key(peer))) ?? await this.initiate(peer);
            const { ciphertext, newSessionBytes } = await this.deps.api.ratchetEncrypt(rec.session, plaintext, aad);
            await this.save(peer, { ...rec, session: newSessionBytes });
            const head = rec.pendingInit ? concat(new Uint8Array([INIT_FLAG]), rec.pendingInit) : new Uint8Array([0]);
            return b64(concat(head, ciphertext));
        });
    }

    private async tryDecrypt(session: Uint8Array, wire: Uint8Array, aad: Uint8Array) {
        try {
            return await this.deps.api.ratchetDecrypt(session, wire, aad);
        } catch {
            return null;
        }
    }

    private async receiverFrom(init: Uint8Array): Promise<Uint8Array | null> {
        try {
            const { sk } = await this.deps.api.x3dhReceive(this.deps.me.dhSecret, this.deps.me.spkSecret, NO_OPK, init);
            try {
                return (await this.deps.api.ratchetInitReceiver(sk, this.deps.me.spkSecret)).sessionBytes;
            } finally {
                sk.fill(0);
            }
        } catch {
            return null;
        }
    }

    /** `decryptDetailed` without the reason: null when the envelope does not open. */
    async decrypt(
        peer: number, envelope: string, aad: Uint8Array, opts: DecryptOptions = {},
    ): Promise<{ mk: Uint8Array; commit(): Promise<void> } | null> {
        const r = await this.decryptDetailed(peer, envelope, aad, opts);
        return 'fail' in r ? null : r;
    }

    /**
     * V4Deps.drDecrypt: the message key, or why it did not open; nothing is saved until `commit`.
     * `adoptInit`: the envelope answers this device's own key request, so its init is adopted
     * even where the lower-id rule would keep our own pending session (a seen ek never is).
     * An init from an identity other than the pinned one is refused (`identity`).
     */
    decryptDetailed(
        peer: number, envelope: string, aad: Uint8Array, opts: DecryptOptions = {},
    ): Promise<{ mk: Uint8Array; commit(): Promise<void> } | { fail: DecryptFailure }> {
        return this.lock.run(peer, async () => {
            const bytes = unb64(envelope);
            if (!bytes || bytes.length < 2) return { fail: 'malformed' as const };
            const hasInit = (bytes[0] & INIT_FLAG) !== 0;
            if (hasInit && bytes.length <= 1 + INIT_LEN) return { fail: 'malformed' as const };
            const init = hasInit ? bytes.slice(1, 1 + INIT_LEN) : null;
            const wire = bytes.slice(hasInit ? 1 + INIT_LEN : 1);

            const current = await this.deps.store.load(this.key(peer));
            const seenEks = current?.seenInitEks ?? [];
            let opened = current ? await this.tryDecrypt(current.session, wire, aad) : null;
            let rebuiltFrom: Uint8Array | null = null;
            if (!opened && init) {
                const ek = init.slice(EK_START, EK_END);
                const rejected = current?.rejectedInitEks ?? [];
                const adoptable = !!opts.adoptInit && rejected.some((e) => sameBytes(e, ek));
                // A known init is an old message read again (its key is spent): never a restart.
                if (!adoptable && seenEks.some((e) => sameBytes(e, ek))) return { fail: 'seen' as const };
                const pin = await this.loadPin(peer);
                if (pin && !sameBytes(pin.dh, init.slice(0, 32))) return { fail: 'identity' as const };
                // QA S1: only a device of the sender's account identity may start a session.
                const vouched = await this.deps.verifyPeer(peer, opts.senderUserId, init.slice(0, 32)).catch(() => false);
                if (!vouched) return { fail: 'identity' as const };
                // …and its bundle really is a device of that identity: the identity signed this
                // DH key (a spliced bundle carries another device's SPK and signature, C1).
                const peerBundle = await this.deps.bundleOf(peer).catch(() => null);
                if (!peerBundle || !sameBytes(peerBundle.slice(32, 64), init.slice(0, 32)) || !(await this.bundleSigned(peerBundle))) {
                    return { fail: 'identity' as const };
                }
                // Both sides initiated: the lower device id keeps its own session and remembers
                // the rejected init, so reading that message again later cannot adopt it.
                if (!opts.adoptInit && current?.pendingInit && this.deps.me.deviceId < peer) {
                    await this.save(peer, {
                        ...current,
                        seenInitEks: [...seenEks, ek].slice(-MAX_SEEN_EKS),
                        rejectedInitEks: [...rejected, ek].slice(-MAX_SEEN_EKS),
                    });
                    return { fail: 'rejected' as const };
                }
                const session = await this.receiverFrom(init);
                opened = session ? await this.tryDecrypt(session, wire, aad) : null;
                if (opened) rebuiltFrom = ek;
            }
            if (!opened) return { fail: !current && !init ? 'no_session' as const : 'failed' as const };
            const newIdentity = rebuiltFrom && init ? init.slice(0, 32) : null;

            const readSession = current?.session ?? null;
            const next: SessionRecord = {
                v: 1, session: opened.newSessionBytes, pendingInit: null,
                seenInitEks: rebuiltFrom && !seenEks.some((e) => sameBytes(e, rebuiltFrom!))
                    ? [...seenEks, rebuiltFrom].slice(-MAX_SEEN_EKS) : seenEks,
                rejectedInitEks: rebuiltFrom ? [] : current?.rejectedInitEks,
            };
            return {
                mk: opened.plaintext,
                commit: () => this.lock.run(peer, async () => {
                    // Saved only if nothing (in this or another tab) changed the session since it was read.
                    const now = await this.deps.store.load(this.key(peer));
                    const unchanged = readSession === null ? now === null : !!now && sameBytes(now.session, readSession);
                    if (!unchanged) return;
                    await this.save(peer, next);
                    if (newIdentity) await this.checkPin(peer, newIdentity).catch(() => undefined);
                }),
            };
        });
    }
}
