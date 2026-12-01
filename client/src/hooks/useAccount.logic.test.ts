import { describe, expect, it } from 'vitest';
import { reduceAccountEvent, type HookState } from './useAccount.logic';

const ready = (deviceId: number): HookState => ({
    kind: 'ready',
    ring: { current: 1, keys: new Map() },
    device: {
        deviceId, dhSecret: new Uint8Array(32), dhPub: new Uint8Array(32),
        spkSecret: new Uint8Array(32), spkPub: new Uint8Array(32), spkSig: new Uint8Array(64),
    },
    identitySignPub: new Uint8Array(32),
});

describe('reduceAccountEvent', () => {
    it('own device removed → needs-keys and a wipe', () => {
        expect(reduceAccountEvent(ready(5), { type: 'deviceRemoved', deviceId: 5 }, null))
            .toEqual({ state: { kind: 'needs-keys' }, effect: 'wipe' });
    });

    it('another device removed → unchanged', () => {
        const s = ready(5);
        expect(reduceAccountEvent(s, { type: 'deviceRemoved', deviceId: 6 }, null)).toEqual({ state: s, effect: 'none' });
    });

    it('deviceRemoved while not ready → unchanged', () => {
        const s: HookState = { kind: 'needs-keys' };
        expect(reduceAccountEvent(s, { type: 'deviceRemoved', deviceId: 5 }, null)).toEqual({ state: s, effect: 'none' });
    });

    it('approval completed for the pending id → fetch', () => {
        const s: HookState = { kind: 'needs-keys' };
        expect(reduceAccountEvent(s, { type: 'deviceApprovalCompleted', id: 'a'.repeat(32) }, 'a'.repeat(32)))
            .toEqual({ state: s, effect: 'fetch' });
    });

    it('approval completed for another id, or with nothing pending → ignored', () => {
        const s: HookState = { kind: 'needs-keys' };
        expect(reduceAccountEvent(s, { type: 'deviceApprovalCompleted', id: 'b'.repeat(32) }, 'a'.repeat(32)).effect).toBe('none');
        expect(reduceAccountEvent(s, { type: 'deviceApprovalCompleted', id: 'a'.repeat(32) }, null).effect).toBe('none');
        expect(reduceAccountEvent(ready(1), { type: 'deviceApprovalCompleted', id: 'a'.repeat(32) }, 'a'.repeat(32)).effect)
            .toBe('none');
    });

    it('ignores malformed events', () => {
        const s = ready(5);
        expect(reduceAccountEvent(s, { type: 'deviceRemoved', deviceId: Number.NaN }, null).effect).toBe('none');
    });
});
