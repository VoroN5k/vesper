// Pure part of useAccount: how socket events change the account state. Kept apart from
// the hook so it can be tested without React, the worker or IndexedDB.
import type { AccountState } from '@/src/lib/v4/accountSetup';

export type HookState = AccountState | { kind: 'loading' };

export type AccountEvent =
    | { type: 'deviceRemoved'; deviceId: number }
    | { type: 'deviceApprovalCompleted'; id: string };

export type AccountEffect = 'none' | 'wipe' | 'fetch';

export function reduceAccountEvent(
    state: HookState,
    event: AccountEvent,
    pendingApprovalId: string | null,
): { state: HookState; effect: AccountEffect } {
    if (event.type === 'deviceRemoved') {
        if (state.kind === 'ready' && Number.isSafeInteger(event.deviceId) && event.deviceId === state.device.deviceId) {
            return { state: { kind: 'needs-keys' }, effect: 'wipe' };
        }
        return { state, effect: 'none' };
    }
    if (state.kind !== 'ready' && pendingApprovalId !== null && event.id === pendingApprovalId) {
        return { state, effect: 'fetch' };
    }
    return { state, effect: 'none' };
}
