// Per-device group sender keys (M2 design §7 "Group"; plan 5a Task 4).
//
// Sending: one sender chain per (conversation, this device). Before each send the chain is
// handed to every member device that lacks it (a DR envelope over the distribution message,
// AAD "vesper-v4gk" ‖ conversation ‖ sender device ‖ recipient device). If any device that
// had the chain is no longer a member device (member removed, device forgotten), the chain
// is replaced first, so it never reaches them again. The chain stays locked for the whole
// encryption (`withSender`), so two sends cannot use the same chain step.
// Receiving: distributions addressed to this device are fetched from the server; a receiver
// is bound to the sender user id the server reported, and used only for that user.
import type { WasmApi } from '../cryptoWorkerClient';
import { cacheGet, cachePut } from '../cryptoDb';
import { UserIdentityChangedError, type DeviceDirectory } from './directory';
import type { Http } from './http';
import { KeyedLock, type LockManagerLike } from './lock';
import { groupDistributionAad } from './messageCrypto';
import type { DeviceSessions } from './sessions';

export interface GroupSenderRecord { v: 1; sender: Uint8Array; distributedTo: number[] }
export interface GroupReceiverRecord { v: 1; receiver: Uint8Array; senderUserId: number; dist: string }

export interface GroupStore {
    loadSender(conv: number): Promise<GroupSenderRecord | null>;
    saveSender(conv: number, r: GroupSenderRecord): Promise<void>;
    loadReceiver(conv: number, senderDeviceId: number): Promise<GroupReceiverRecord | null>;
    saveReceiver(conv: number, senderDeviceId: number, r: GroupReceiverRecord): Promise<void>;
}

const INBOX_MIN_INTERVAL_MS = 10_000;
const senderKey = (conv: number) => `gs:${conv}`;
const receiverKey = (conv: number, dev: number) => `gr:${conv}:${dev}`;

export function memoryGroupStore(): GroupStore {
    const m = new Map<string, unknown>();
    return {
        loadSender: async (c) => (m.get(senderKey(c)) as GroupSenderRecord | undefined) ?? null,
        saveSender: async (c, r) => { m.set(senderKey(c), r); },
        loadReceiver: async (c, d) => (m.get(receiverKey(c, d)) as GroupReceiverRecord | undefined) ?? null,
        saveReceiver: async (c, d, r) => { m.set(receiverKey(c, d), r); },
    };
}

/** IndexedDB-backed store (`vesper-cache-v4` / `group`); malformed records read as absent. */
export function idbGroupStore(): GroupStore {
    return {
        loadSender: async (c) => {
            const r = await cacheGet<GroupSenderRecord>('group', senderKey(c));
            return r && r.v === 1 && r.sender instanceof Uint8Array && Array.isArray(r.distributedTo) ? r : null;
        },
        saveSender: (c, r) => cachePut('group', senderKey(c), r),
        loadReceiver: async (c, d) => {
            const r = await cacheGet<GroupReceiverRecord>('group', receiverKey(c, d));
            return r && r.v === 1 && r.receiver instanceof Uint8Array && Number.isSafeInteger(r.senderUserId) ? r : null;
        },
        saveReceiver: (c, d, r) => cachePut('group', receiverKey(c, d), r),
    };
}

export interface GroupKeysDeps {
    api: Pick<WasmApi, 'groupSenderGenerate' | 'groupSenderDistMsg' | 'groupReceiverFromDist'>;
    http: Http;
    store: GroupStore;
    sessions: DeviceSessions;
    directory: DeviceDirectory;
    me: { userId: number; deviceId: number };
    /** Cross-tab lock manager (navigator.locks in the browser); omitted in tests. */
    locks?: LockManagerLike;
}

interface InboxRow { senderDeviceId: number; senderUserId: number; ciphertext: string; updatedAt: string }

function parseInbox(data: unknown): InboxRow[] {
    if (!Array.isArray(data)) return [];
    const rows: InboxRow[] = [];
    for (const r of data as Array<Record<string, unknown> | null>) {
        if (!r || !Number.isSafeInteger(r.senderDeviceId) || !Number.isSafeInteger(r.senderUserId)) continue;
        if (typeof r.ciphertext !== 'string' || typeof r.updatedAt !== 'string') continue;
        rows.push({ senderDeviceId: r.senderDeviceId as number, senderUserId: r.senderUserId as number, ciphertext: r.ciphertext, updatedAt: r.updatedAt });
    }
    return rows;
}

export class GroupKeys {
    private readonly lock: KeyedLock<number>;
    /** Last inbox fetch per `${conv}:${senderDevice}` it was made for. */
    private readonly lastInbox = new Map<string, number>();
    /** QA S1: members left out of the last chain because their identity key changed. */
    private readonly keyChanged = new Map<number, number[]>();
    private now: () => number = Date.now;

    constructor(private readonly deps: GroupKeysDeps) {
        // One chain per conversation and device, shared by the tabs of this browser.
        this.lock = new KeyedLock<number>(`vesper-gs-${deps.me.deviceId}`, deps.locks);
    }

    /**
     * Devices the chain must reach: every trusted device of every other member. A member whose
     * identity key changed is left out (and named by keyChangedUsers) so one member, or the
     * server, cannot stop the whole group (QA S1).
     */
    private async targets(conv: number): Promise<number[]> {
        const members = (await this.deps.directory.membersOf(conv)).filter((u) => u !== this.deps.me.userId);
        const skipped: number[] = [];
        const lists = await Promise.all(members.map((u) => this.deps.directory.devicesOf(u).catch((e: unknown) => {
            if (!(e instanceof UserIdentityChangedError)) throw e;
            skipped.push(u);
            return [];
        })));
        this.keyChanged.set(conv, skipped.sort((a, b) => a - b));
        return lists.flat().map((d) => d.id);
    }

    /** Members of `conv` left out at the last send because their security key changed. */
    keyChangedUsers(conv: number): number[] {
        return this.keyChanged.get(conv) ?? [];
    }

    private async distribute(conv: number, rec: GroupSenderRecord, devices: number[]): Promise<number[]> {
        if (devices.length === 0) return [];
        const { distMsg } = await this.deps.api.groupSenderDistMsg(rec.sender);
        const items: Array<{ recipientDeviceId: number; ciphertext: string }> = [];
        try {
            for (const recipientDeviceId of devices) {
                try {
                    const aad = groupDistributionAad(conv, this.deps.me.deviceId, recipientDeviceId);
                    items.push({ recipientDeviceId, ciphertext: await this.deps.sessions.encrypt(recipientDeviceId, distMsg, aad) });
                } catch {
                    // No usable session or bundle: retried at the next send.
                }
            }
        } finally {
            distMsg.fill(0);
        }
        if (items.length === 0) return [];
        await this.deps.http.post(`/conversations/${conv}/group-keys`, { senderDeviceId: this.deps.me.deviceId, items });
        return items.map((i) => i.recipientDeviceId);
    }

    /**
     * Runs `fn` with this device's current sender chain for `conv` (rotated and distributed
     * as needed) and saves the chain `fn` returns, all under one lock.
     */
    withSender<T>(
        conv: number,
        fn: (senderBytes: Uint8Array, distributedTo: number[]) => Promise<{ newSenderBytes: Uint8Array; result: T }>,
    ): Promise<T> {
        return this.lock.run(conv, async () => {
            const targets = await this.targets(conv);
            let rec = await this.deps.store.loadSender(conv);
            if (rec && rec.distributedTo.some((d) => !targets.includes(d))) rec = null; // someone left: new chain
            if (!rec) {
                const { senderBytes, distMsg } = await this.deps.api.groupSenderGenerate();
                distMsg.fill(0);
                rec = { v: 1, sender: senderBytes, distributedTo: [] };
            }
            const missing = targets.filter((d) => !rec!.distributedTo.includes(d));
            const reached = await this.distribute(conv, rec, missing);
            rec = { ...rec, distributedTo: [...rec.distributedTo, ...reached] };
            await this.deps.store.saveSender(conv, rec);

            const { newSenderBytes, result } = await fn(rec.sender, [...rec.distributedTo]);
            await this.deps.store.saveSender(conv, { ...rec, sender: newSenderBytes });
            return result;
        });
    }

    /** Test hook for the inbox throttle. */
    setClock(now: () => number): void {
        this.now = now;
    }

    /** Opens new or updated distributions addressed to this device. */
    private async fetchInbox(conv: number): Promise<void> {
        const { data } = await this.deps.http.get<unknown>(`/conversations/${conv}/group-keys?deviceId=${this.deps.me.deviceId}`);
        for (const row of parseInbox(data)) {
            const existing = await this.deps.store.loadReceiver(conv, row.senderDeviceId);
            if (existing && existing.dist === row.updatedAt) continue;
            const aad = groupDistributionAad(conv, row.senderDeviceId, this.deps.me.deviceId);
            const opened = await this.deps.sessions.decrypt(row.senderDeviceId, row.ciphertext, aad, { senderUserId: row.senderUserId });
            if (!opened) continue;
            try {
                const { receiverBytes } = await this.deps.api.groupReceiverFromDist(opened.mk);
                await opened.commit();
                await this.deps.store.saveReceiver(conv, row.senderDeviceId, {
                    v: 1, receiver: receiverBytes, senderUserId: row.senderUserId, dist: row.updatedAt,
                });
            } catch {
                // Not a valid distribution message: ignore it.
            } finally {
                opened.mk.fill(0);
            }
        }
    }

    /**
     * Receiver state for `senderDeviceId` in `conv`, only if it belongs to `senderUserId`.
     * Fetches the inbox when unknown, or when `refresh` (e.g. after the chain was rotated).
     */
    receiverFor(conv: number, senderDeviceId: number, senderUserId: number, opts: { refresh?: boolean } = {}): Promise<Uint8Array | null> {
        return this.lock.run(conv, async () => {
            let rec = await this.deps.store.loadReceiver(conv, senderDeviceId);
            const slot = `${conv}:${senderDeviceId}`;
            const last = this.lastInbox.get(slot);
            const due = last === undefined || this.now() - last > INBOX_MIN_INTERVAL_MS;
            if ((!rec || opts.refresh) && due) {
                // At most one inbox request per sender device per interval: a page of unreadable
                // messages from one device would otherwise trip the server's rate limit, while a
                // different sender's first message still fetches its freshly distributed key.
                this.lastInbox.set(slot, this.now());
                await this.fetchInbox(conv).catch(() => undefined);
                rec = await this.deps.store.loadReceiver(conv, senderDeviceId);
            }
            return rec && rec.senderUserId === senderUserId ? rec.receiver : null;
        });
    }

    saveReceiver(conv: number, senderDeviceId: number, senderUserId: number, bytes: Uint8Array): Promise<void> {
        return this.lock.run(conv, async () => {
            const rec = await this.deps.store.loadReceiver(conv, senderDeviceId);
            if (!rec || rec.senderUserId !== senderUserId) return;
            await this.deps.store.saveReceiver(conv, senderDeviceId, { ...rec, receiver: bytes });
        });
    }
}
