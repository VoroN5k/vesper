import { describe, expect, it, vi } from 'vitest';
import { freshTokenDelayMs, onServerDisconnect, refreshDelayMs, tokenExpSeconds, tokenTimes } from './tokenTiming';

const NOW = 1_800_000_000_000;
const nowS = NOW / 1000;

function jwt(payload: object): string {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(payload)}.sig`;
}

describe('refreshDelayMs', () => {
    it('schedules a refresh before exp', () => {
        expect(refreshDelayMs(nowS + 300, NOW)).toBe(240_000);
        expect(refreshDelayMs(nowS + 30, NOW)).toBe(5_000);
        expect(refreshDelayMs(nowS - 10, NOW)).toBe(5_000);
    });

    it('never waits longer than 4 minutes', () => {
        expect(refreshDelayMs(nowS + 3600, NOW)).toBe(240_000);
    });
});

describe('freshTokenDelayMs', () => {
    it('does not loop when the device clock runs ahead: a fresh token waits its own lifetime', () => {
        // Issued and expiring "in the past" by the local clock (clock 10 minutes fast).
        expect(freshTokenDelayMs({ iat: nowS - 600, exp: nowS - 300 })).toBe(240_000);
    });

    it('clamps odd lifetimes', () => {
        expect(freshTokenDelayMs({ iat: 100, exp: 110 })).toBe(5_000);
        expect(freshTokenDelayMs({ iat: 100, exp: 100 + 3600 })).toBe(240_000);
    });
});

describe('tokenTimes', () => {
    it('reads iat and exp', () => {
        expect(tokenTimes(jwt({ iat: 1000, exp: 1300 }))).toEqual({ iat: 1000, exp: 1300 });
        expect(tokenTimes(jwt({ exp: 1300 }))).toBeNull();
    });
});

describe('tokenExpSeconds', () => {
    it('reads exp from the payload', () => {
        expect(tokenExpSeconds(jwt({ sub: 1, exp: 1234 }))).toBe(1234);
    });

    it('returns null for a malformed token or a missing exp', () => {
        expect(tokenExpSeconds('not-a-jwt')).toBeNull();
        expect(tokenExpSeconds(jwt({ sub: 1 }))).toBeNull();
        expect(tokenExpSeconds(`a.${Buffer.from('{oops').toString('base64url')}.c`)).toBeNull();
    });
});

describe('onServerDisconnect', () => {
    it('reconnects after a server disconnect when a fresh token is available', async () => {
        const refresh = vi.fn().mockResolvedValue('new-token');
        const connect = vi.fn();
        await onServerDisconnect('io server disconnect', refresh, connect);
        expect(refresh).toHaveBeenCalledOnce();
        expect(connect).toHaveBeenCalledOnce();
    });

    it('does nothing when refresh fails', async () => {
        const connect = vi.fn();
        await onServerDisconnect('io server disconnect', vi.fn().mockResolvedValue(null), connect);
        expect(connect).not.toHaveBeenCalled();
    });

    it('ignores client-initiated disconnects', async () => {
        const refresh = vi.fn();
        const connect = vi.fn();
        // A client disconnect is deliberate (logout); a transport drop reconnects on its own.
        await onServerDisconnect('io client disconnect', refresh, connect);
        await onServerDisconnect('transport close', refresh, connect);
        expect(refresh).not.toHaveBeenCalled();
        expect(connect).not.toHaveBeenCalled();
    });
});
