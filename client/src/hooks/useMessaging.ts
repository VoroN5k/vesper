'use client';

// One Messenger per ready account and device (M2 plan 5a): DR sessions, group keys and the
// device directory are shared by every component of the tab. Rebuilt when the user, the
// device or the history-key version changes; null until the account is ready.
// Plan 5c: the background Inbox and KeyRepair live next to it (one per Messenger).
import { useMemo } from 'react';
import { useAccount } from '@/src/hooks/useAccount';
import { useAuthStore } from '@/src/store/useAuthStore';
import api from '@/src/lib/axios';
import { wasm } from '@/src/lib/cryptoWorkerClient';
import { forgetPayload, loadPayload, purgeExpiredPayloads, savePayload } from '@/src/lib/cryptoDb';
import type { DeviceKeys } from '@/src/lib/v4/deviceKeys';
import { DeviceDirectory } from '@/src/lib/v4/directory';
import { GroupKeys, idbGroupStore } from '@/src/lib/v4/groupKeys';
import { Inbox, type InboxConv } from '@/src/lib/v4/inbox';
import { idbInboxStore } from '@/src/lib/v4/inboxStore';
import type { LoadedRing } from '@/src/lib/v4/keyRingStore';
import { Messenger, type ConvRef } from '@/src/lib/v4/messenger';
import { KeyRepair } from '@/src/lib/v4/repair';
import { DeviceSessions, idbSessionStore } from '@/src/lib/v4/sessions';
import { browserLocks } from '@/src/lib/v4/lock';

interface Shared { key: string; messenger: Messenger; inbox: Inbox; repair: KeyRepair }
let shared: Shared | null = null;

/** Chats the inbox knows (kept by useInbox from the conversation list). */
const knownConversations = new Map<number, InboxConv>();

export function rememberConversations(list: InboxConv[]): void {
    for (const c of list) knownConversations.set(c.id, c);
}

export function knownConversationList(): InboxConv[] {
    return [...knownConversations.values()];
}

/** POST that outlives the page (fetch keepalive), for history envelopes on tab close. */
function keepalivePost(url: string, body: unknown): void {
    const token = useAuthStore.getState().accessToken;
    void fetch(`${api.defaults.baseURL ?? ''}${url}`, {
        method: 'POST', keepalive: true, credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
    }).catch(() => undefined);
}

/** The tab-wide Messenger, Inbox and KeyRepair for this account and device (built once per key). */
function sharedFor(userId: number, device: DeviceKeys, ring: LoadedRing, identitySignPub: Uint8Array): Shared {
    const key = `${userId}:${device.deviceId}:${ring.current}`;
    if (shared?.key === key) return shared;
    const me = { userId, deviceId: device.deviceId };
    const sessionStore = idbSessionStore();
    // QA S1: peer identities are pinned per user next to the per-device session pins.
    const directory = new DeviceDirectory(api, { pins: sessionStore, me: { userId, deviceId: device.deviceId, identitySignPub } });
    const locks = browserLocks();
    const store = idbInboxStore(device.deviceId);
    const sessions = new DeviceSessions({
        api: wasm, store: sessionStore, me: device, bundleOf: (id) => directory.bundleOf(id), locks,
        verifyPeer: (peer, user, dh) => directory.vouches(peer, user, dh),
    });
    const groups = new GroupKeys({ api: wasm, http: api, store: idbGroupStore(), sessions, directory, me, locks });
    const messenger = new Messenger({
        v4: { wasm, ring: { userId, current: ring.current, keys: ring.keys } },
        sessions, groups, directory, http: api,
        cache: { load: loadPayload, save: savePayload },
        me,
        sendLog: store,
        keepalive: keepalivePost,
    });
    const conversation = (id: number): ConvRef | null => {
        const c = knownConversations.get(id);
        return c ? { id: c.id, type: c.type } : null;
    };
    const repair = new KeyRepair({ http: api, store, messenger, me, conversation, locks });
    const inbox = new Inbox({ messenger, repair, store, http: api, me, locks, forget: forgetPayload });
    shared = { key, messenger, inbox, repair };
    // Self-destructed plaintext from earlier sessions leaves the cache (plan 5b §5).
    void purgeExpiredPayloads().catch(() => undefined);
    void repair.pruneSendLog().catch(() => undefined);
    return shared;
}

export function useMessaging(): Messenger | null {
    const { state } = useAccount();
    const userId = useAuthStore((s) => s.user?.id ?? null);
    const ready = state.kind === 'ready' ? state : null;
    return useMemo(
        () => (ready && userId !== null ? sharedFor(userId, ready.device, ready.ring, ready.identitySignPub).messenger : null),
        [ready, userId],
    );
}

/** The Inbox and KeyRepair built with `messenger` (null when it is not the current one). */
export function inboxFor(messenger: Messenger | null): { inbox: Inbox; repair: KeyRepair } | null {
    return messenger && shared?.messenger === messenger ? { inbox: shared.inbox, repair: shared.repair } : null;
}
