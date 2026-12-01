// Who to encrypt for: a user's devices with their X3DH bundles, and a conversation's
// members, cached briefly. Everything the server returns here is untrusted: malformed
// rows are dropped; bundle signatures are checked when a session is built (sessions.ts).
//
// QA S1: a device is trusted only if its bundle carries its user's account identity
// signing key (bytes 0..32). That key is pinned per user on first contact (TOFU) and never
// silently replaced; the own key comes from the local account keys, never from the server.
// First contact against a malicious server stays open until safety numbers (M4).
import { DEVICE_BUNDLE_LEN } from './deviceKeys';
import { unb64 } from './encoding';
import type { Http } from './http';

export interface DeviceEntry { id: number; bundle: Uint8Array }

/** The server reports a different identity key for a user than the one pinned here. */
export class UserIdentityChangedError extends Error {
    constructor(readonly userId: number) { super(`identity key of user ${userId} changed`); }
}

/** A device that exists but does not carry its owner's identity key: never encrypt to it. */
export class UntrustedDeviceError extends Error {
    constructor(readonly deviceId: number) { super(`device ${deviceId} is not signed by its account identity`); }
}

type Lookup =
    | { status: 'ok'; value: { userId: number; bundle: Uint8Array } }
    | { status: 'missing' }
    | { status: 'untrusted' };

export interface DirectoryPins {
    getMeta(key: string): Promise<unknown>;
    putMeta(key: string, value: unknown): Promise<void>;
}

export interface DirectoryOptions {
    pins: DirectoryPins;
    me: { userId: number; deviceId: number; identitySignPub: Uint8Array };
    ttlMs?: number;
    now?: () => number;
}

const DEFAULT_TTL_MS = 30_000;
const SIGN_LEN = 32;

function parseBundle(v: unknown): Uint8Array | null {
    const bytes = typeof v === 'string' ? unb64(v) : null;
    return bytes && bytes.length === DEVICE_BUNDLE_LEN ? bytes : null;
}

function parseKey(v: unknown): Uint8Array | null {
    const bytes = typeof v === 'string' ? unb64(v) : null;
    return bytes && bytes.length === SIGN_LEN ? bytes : null;
}

function positiveId(v: unknown): number | null {
    return Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : null;
}

/** Constant-time for equal lengths (lengths are public). */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
}

const carries = (bundle: Uint8Array, key: Uint8Array) => sameBytes(bundle.subarray(0, SIGN_LEN), key);

export class DeviceDirectory {
    private readonly ttlMs: number;
    private readonly now: () => number;
    private readonly devices = new Map<number, { at: number; value: DeviceEntry[] }>();
    private readonly owners = new Map<number, { at: number; value: Lookup }>();

    constructor(private readonly http: Http, private readonly opts: DirectoryOptions) {
        this.ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
        this.now = opts.now ?? Date.now;
    }

    private fresh(at: number): boolean {
        return this.now() - at <= this.ttlMs;
    }

    private pinKey(userId: number): string {
        return `uid:${this.opts.me.deviceId}:${userId}`;
    }

    /**
     * The pinned key, or null when there is none. A failed read or an unreadable record throws:
     * treating it as "no pin" would re-pin whatever the server says (final review M1).
     */
    private async loadPin(userId: number): Promise<Uint8Array | null> {
        const r = await this.opts.pins.getMeta(this.pinKey(userId)) as { v?: unknown; sign?: unknown } | null | undefined;
        if (r === null || r === undefined) return null;
        if (r.v === 1 && r.sign instanceof Uint8Array && r.sign.length === SIGN_LEN) return r.sign;
        throw new Error(`unreadable identity pin for user ${userId}`);
    }

    /**
     * The identity key `userId`'s devices must carry: own key for this account; else the pin,
     * or — on first contact — the server's key, which is then pinned. Throws when the server's
     * key differs from the pin; null when there is nothing to trust.
     */
    private async trustedKey(userId: number, serverKey: Uint8Array | null): Promise<Uint8Array | null> {
        if (userId === this.opts.me.userId) return this.opts.me.identitySignPub;
        const pin = await this.loadPin(userId);
        if (pin) {
            if (serverKey && !sameBytes(serverKey, pin)) throw new UserIdentityChangedError(userId);
            return pin;
        }
        if (!serverKey) return null;
        // Another tab may have pinned meanwhile: never overwrite an existing pin.
        const again = await this.loadPin(userId);
        if (again) {
            if (!sameBytes(again, serverKey)) throw new UserIdentityChangedError(userId);
            return again;
        }
        await this.opts.pins.putMeta(this.pinKey(userId), { v: 1, sign: serverKey });
        return serverKey;
    }

    async devicesOf(userId: number): Promise<DeviceEntry[]> {
        const hit = this.devices.get(userId);
        if (hit && this.fresh(hit.at)) return hit.value;
        const { data } = await this.http.get<{ identitySignPub?: unknown; devices?: unknown } | null>(`/keys/v3/devices/${userId}`);
        const trusted = await this.trustedKey(userId, parseKey(data?.identitySignPub));
        const rows = Array.isArray(data?.devices) ? data.devices : [];
        const value: DeviceEntry[] = [];
        for (const row of rows) {
            const r = row as { id?: unknown; bundle?: unknown } | null;
            const id = positiveId(r?.id);
            const bundle = parseBundle(r?.bundle);
            if (id !== null && bundle && trusted && carries(bundle, trusted)) value.push({ id, bundle });
        }
        this.devices.set(userId, { at: this.now(), value });
        for (const d of value) this.owners.set(d.id, { at: this.now(), value: { status: 'ok', value: { userId, bundle: d.bundle } } });
        return value;
    }

    /**
     * One device with its owner, or null when missing, malformed or not carrying its owner's
     * identity key (a rogue device). Throws `UserIdentityChangedError` when the owner's
     * identity no longer matches the pin.
     */
    async deviceOf(deviceId: number): Promise<{ userId: number; bundle: Uint8Array } | null> {
        const r = await this.lookup(deviceId);
        return r.status === 'ok' ? r.value : null;
    }

    /**
     * The device's bundle: null when missing or unreachable (try again later); throws
     * `UntrustedDeviceError` for a device without its owner's key and
     * `UserIdentityChangedError` when the owner's identity changed (refuse, do not retry).
     */
    async bundleOf(deviceId: number): Promise<Uint8Array | null> {
        const r = await this.lookup(deviceId);
        if (r.status === 'untrusted') throw new UntrustedDeviceError(deviceId);
        return r.status === 'ok' ? r.value.bundle : null;
    }

    private async lookup(deviceId: number): Promise<Lookup> {
        const hit = this.owners.get(deviceId);
        if (hit && this.fresh(hit.at)) return hit.value;
        let row: { userId: number; bundle: Uint8Array } | null;
        try {
            const { data } = await this.http.get<{ userId?: unknown; bundle?: unknown } | null>(`/keys/v3/device/${deviceId}`);
            const userId = positiveId(data?.userId);
            const bundle = parseBundle(data?.bundle);
            row = userId !== null && bundle ? { userId, bundle } : null;
        } catch {
            return { status: 'missing' };                      // not cached: may be a network error
        }
        let value: Lookup = { status: 'missing' };
        if (row) {
            // The owner's key: own, pinned, or first contact through the user's directory entry.
            let trusted = await this.trustedKey(row.userId, null);
            if (!trusted) {
                await this.devicesOf(row.userId);
                trusted = await this.trustedKey(row.userId, null);
            }
            if (trusted && carries(row.bundle, trusted)) {
                value = { status: 'ok', value: row };
            } else {
                // A device without the pinned key: either a rogue device or the whole identity
                // changed on the server — the user's entry tells which (throws then).
                if (trusted && row.userId !== this.opts.me.userId) {
                    this.devices.delete(row.userId);
                    await this.devicesOf(row.userId);
                }
                value = { status: 'untrusted' };
            }
        }
        this.owners.set(deviceId, { at: this.now(), value });
        return value;
    }

    /**
     * QA S1 (DeviceSessions.verifyPeer): `deviceId` is a trusted device of `userId` whose
     * identity DH key (bundle bytes 32..64) is `initDh`. False on any doubt, never throws.
     */
    async vouches(deviceId: number, userId: number | undefined, initDh: Uint8Array): Promise<boolean> {
        if (userId === undefined) return false;
        try {
            const d = await this.deviceOf(deviceId);
            return !!d && d.userId === userId && sameBytes(d.bundle.subarray(32, 64), initDh);
        } catch {
            return false;
        }
    }

    async membersOf(conversationId: number): Promise<number[]> {
        const { data } = await this.http.get<{ members?: unknown }>(`/conversations/${conversationId}`);
        const members = Array.isArray(data?.members) ? data.members : [];
        return members
            .map((m) => positiveId((m as { userId?: unknown } | null)?.userId))
            .filter((id): id is number => id !== null);
    }

    invalidate(userId?: number): void {
        if (userId === undefined) {
            this.devices.clear();
            this.owners.clear();
        } else {
            this.devices.delete(userId);
            for (const [id, o] of this.owners) if (o.value.status === 'ok' && o.value.value.userId === userId) this.owners.delete(id);
        }
    }
}
