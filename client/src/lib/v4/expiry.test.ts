import { describe, expect, it } from 'vitest';
import { expiryDeadline } from './expiry';

const t0 = '2026-11-29T10:00:00.000Z';
const ms = (iso: string) => new Date(iso).getTime();

describe('expiryDeadline', () => {
    it('counts from createdAt', () => {
        expect(expiryDeadline({ createdAt: t0 }, 30)).toBe(ms(t0) + 30_000);
    });

    it('deadline counts from scheduledAt', () => {
        const at = '2026-11-29T12:00:00.000Z';
        expect(expiryDeadline({ createdAt: t0, scheduledAt: at }, 300)).toBe(ms(at) + 300_000);
    });

    it('server expiresAt earlier wins', () => {
        const early = '2026-11-29T10:00:10.000Z';
        expect(expiryDeadline({ createdAt: t0, expiresAt: early }, 3600)).toBe(ms(early));
    });

    it('server expiresAt later never extends', () => {
        const late = '2026-11-30T10:00:00.000Z';
        expect(expiryDeadline({ createdAt: t0, expiresAt: late }, 30)).toBe(ms(t0) + 30_000);
    });

    it('server expiresAt alone still counts', () => {
        const at = '2026-11-29T10:05:00.000Z';
        expect(expiryDeadline({ createdAt: t0, expiresAt: at }, undefined)).toBe(ms(at));
    });

    it('no ttl and no expiresAt → null', () => {
        expect(expiryDeadline({ createdAt: t0, expiresAt: null, scheduledAt: null }, undefined)).toBeNull();
    });

    it('an unparsable server date is ignored, never extending', () => {
        expect(expiryDeadline({ createdAt: t0, expiresAt: 'garbage' }, 30)).toBe(ms(t0) + 30_000);
        expect(expiryDeadline({ createdAt: 'garbage' }, 30)).toBe(0);
    });
});
