'use client';

// The account lifecycle on this device (M2): one shared state for every component, backed
// by lib/v4/accountSetup.ts (all decisions live there and are unit-tested). This hook only
// wires it to the logged-in user, the HTTP client, IndexedDB and socket events.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import api from '@/src/lib/axios';
import { wasm } from '@/src/lib/cryptoWorkerClient';
import { useAuthStore } from '@/src/store/useAuthStore';
import { useSocket } from '@/src/context/SocketContext';
import { clearAllCryptoState, purgeLegacyStorage } from '@/src/lib/cryptoDb';
import { KeyRingStore, idbKeyValueStore } from '@/src/lib/v4/keyRingStore';
import {
    bootstrap, completeApproval, createAccountKeys, forgetThisDevice as forgetDevice,
    replaceRecoveryKey as replaceKey, unlockWithRecoveryKey, type AccountDeps, type AccountState,
} from '@/src/lib/v4/accountSetup';
import { approveDevice as approve, createApprovalReceiver, startApproval as start, type PendingApproval, type ReceiveResult } from '@/src/lib/v4/approval';
import { reduceAccountEvent, type AccountEvent, type HookState } from './useAccount.logic';

export interface DeviceInfo { id: number; deviceName: string | null; createdAt: string; lastSeenAt: string }
export interface PendingApprovalInfo { id: string; userAgent: string | null; location: string | null; createdAt: string; expiresAt: string }

interface Snapshot {
    state: HookState;
    /** This (new) device's approval request while it waits for an own device. */
    approval: PendingApproval | null;
    approvalFailed: boolean;
}

const POLL_MS = 4000;

let snap: Snapshot = { state: { kind: 'loading' }, approval: null, approvalFailed: false };
let forUser: number | null = null;
let running: Promise<void> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
/** Deduplicating poller of the current approval (see createApprovalReceiver). */
let receiver: (() => Promise<ReceiveResult>) | null = null;
let startSeq = 0;
let keyStore: KeyRingStore | null = null;
const listeners = new Set<() => void>();
const wiredSockets = new WeakSet<object>();

function update(patch: Partial<Snapshot>) {
    snap = { ...snap, ...patch };
    if (patch.state?.kind === 'ready') {
        // Ask the browser not to evict keys and caches under storage pressure (M2 §9).
        navigator.storage?.persist?.().catch(() => undefined);
    }
    listeners.forEach((l) => l());
}

function store(): KeyRingStore {
    keyStore ??= new KeyRingStore(idbKeyValueStore(), async (b) => (await wasm.accountKeysValidate(b)).valid, wasm);
    return keyStore;
}

function deps(userId: number): AccountDeps {
    return {
        api: wasm, http: api, store: store(), userId,
        userAgent: navigator.userAgent,
        clearLocalCaches: clearAllCryptoState,
    };
}

function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
}

async function runBootstrap(userId: number) {
    if (running) return running;
    running = (async () => {
        await purgeLegacyStorage().catch(() => undefined);
        const state = await bootstrap(deps(userId));
        if (forUser === userId) update({ state });
    })().finally(() => { running = null; });
    return running;
}

async function pollApproval(userId: number) {
    const p = snap.approval;
    const poll = receiver;
    if (!p || !poll) return;
    if (Date.parse(p.expiresAt) < Date.now()) {
        stopPolling();
        update({ approval: null, approvalFailed: true });
        return;
    }
    const r = await poll().catch((): ReceiveResult => ({ status: 'pending' }));
    if (r.status === 'pending') return;
    if (snap.approval !== p) {
        // Superseded (cancelled or restarted) while the request was in flight.
        if (r.status === 'done') r.accountKeys.fill(0);
        return;
    }
    stopPolling();
    if (r.status === 'failed') {
        update({ approval: null, approvalFailed: true });
        return;
    }
    const state = await completeApproval(deps(userId), r.accountKeys);
    update({ state, approval: null, approvalFailed: false });
}

async function onEvent(event: AccountEvent) {
    const userId = forUser;
    if (userId === null) return;
    const { state, effect } = reduceAccountEvent(snap.state, event, snap.approval?.id ?? null);
    if (effect === 'wipe') {
        await store().forget(userId).catch(() => undefined);
        await clearAllCryptoState().catch(() => undefined);
        update({ state });
    } else if (effect === 'fetch') {
        await pollApproval(userId);
    }
}

function subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
}

export function useAccount() {
    const userId = useAuthStore((s) => s.user?.id ?? null);
    const accessToken = useAuthStore((s) => s.accessToken);
    const socket = useSocket();
    const current = useSyncExternalStore(subscribe, () => snap, () => snap);

    useEffect(() => {
        if (userId === forUser) return;
        stopPolling();
        receiver = null;
        snap.approval?.keypair.fill(0);
        snap.approval?.otp.fill(0);
        forUser = userId;
        update({ state: { kind: 'loading' }, approval: null, approvalFailed: false });
    }, [userId]);

    useEffect(() => {
        if (userId === null || !accessToken || snap.state.kind !== 'loading') return;
        void runBootstrap(userId);
    }, [userId, accessToken, current.state.kind]);

    useEffect(() => {
        if (!socket || wiredSockets.has(socket)) return;
        wiredSockets.add(socket);
        socket.on('deviceRemoved', (d: { deviceId?: unknown }) => {
            void onEvent({ type: 'deviceRemoved', deviceId: Number(d?.deviceId) });
        });
        socket.on('deviceApprovalCompleted', (d: { id?: unknown }) => {
            if (typeof d?.id === 'string') void onEvent({ type: 'deviceApprovalCompleted', id: d.id });
        });
    }, [socket]);

    const need = useCallback(() => {
        if (userId === null) throw new Error('not logged in');
        return userId;
    }, [userId]);

    const createKeys = useCallback(async () => {
        const uid = need();
        const r = await createAccountKeys(deps(uid));
        return {
            recoveryKey: r.recoveryKey,
            commit: async (retyped: string) => {
                const res = await r.commit(retyped);
                if (res === 'taken') {
                    update({ state: { kind: 'loading' } });
                    await runBootstrap(uid);
                } else if (typeof res === 'object') {
                    update({ state: res });
                }
                return res;
            },
        };
    }, [need]);

    const unlock = useCallback(async (input: string) => {
        const res = await unlockWithRecoveryKey(deps(need()), input);
        if (typeof res === 'object') update({ state: res });
        return res;
    }, [need]);

    const startApproval = useCallback(async () => {
        const uid = need();
        const seq = ++startSeq;
        stopPolling();
        const approval = await start(wasm, api);
        if (seq !== startSeq) {
            // A newer start (e.g. React StrictMode remount) superseded this one.
            approval.keypair.fill(0);
            approval.otp.fill(0);
            return approval;
        }
        stopPolling();
        receiver = createApprovalReceiver(wasm, api, approval, uid);
        update({ approval, approvalFailed: false });
        pollTimer = setInterval(() => { void pollApproval(uid); }, POLL_MS);
        return approval;
    }, [need]);

    const cancelApproval = useCallback(() => {
        stopPolling();
        startSeq++;
        receiver = null;
        snap.approval?.keypair.fill(0);
        snap.approval?.otp.fill(0);
        update({ approval: null, approvalFailed: false });
    }, []);

    /** On a ready device: hand the account keys to the new device `id` (code from its QR). */
    const approveDevice = useCallback(async (req: { id: string; code: string }) => {
        const uid = need();
        const accountKeys = await store().exportAccountKeys(uid);
        if (!accountKeys) return 'not_found' as const;
        return approve(wasm, api, { ...req, userId: uid, accountKeys });
    }, [need]);

    const listDevices = useCallback(async () => (await api.get<DeviceInfo[]>('/devices/me')).data, []);
    const listPendingApprovals = useCallback(async () => (await api.get<PendingApprovalInfo[]>('/device-approvals')).data, []);
    const forgetOtherDevice = useCallback(async (deviceId: number) => { await api.delete(`/devices/${deviceId}`); }, []);

    const forgetThisDevice = useCallback(async () => {
        await forgetDevice(deps(need()));
        update({ state: { kind: 'needs-keys' } });
    }, [need]);

    const replaceRecoveryKey = useCallback(() => replaceKey(deps(need())), [need]);

    const retry = useCallback(async () => {
        update({ state: { kind: 'loading' } });
        await runBootstrap(need());
    }, [need]);

    return {
        state: current.state,
        approval: current.approval,
        approvalFailed: current.approvalFailed,
        createKeys, unlock, startApproval, cancelApproval, approveDevice,
        listDevices, listPendingApprovals, forgetOtherDevice, forgetThisDevice,
        replaceRecoveryKey, retry,
    };
}

export type { AccountState };
