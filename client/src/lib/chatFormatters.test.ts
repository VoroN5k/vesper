import { describe, expect, it } from 'vitest';
import { EDIT_WINDOW_MS, isWithinEditWindow } from '@/src/lib/chatFormatters';

describe('isWithinEditWindow', () => {
    const sentAt = '2026-01-01T12:00:00.000Z';
    const sentMs = Date.parse(sentAt);

    it('allows editing right after sending', () => {
        expect(isWithinEditWindow(sentAt, sentMs + 1_000)).toBe(true);
    });

    it('allows editing exactly at the end of the window', () => {
        expect(isWithinEditWindow(sentAt, sentMs + EDIT_WINDOW_MS)).toBe(true);
    });

    it('refuses editing after the window has passed', () => {
        expect(isWithinEditWindow(sentAt, sentMs + EDIT_WINDOW_MS + 1)).toBe(false);
    });

    it('accepts a Date as well as an ISO string', () => {
        expect(isWithinEditWindow(new Date(sentMs), sentMs + 1_000)).toBe(true);
    });

    it('refuses editing for an unparseable timestamp', () => {
        expect(isWithinEditWindow('not a date', sentMs)).toBe(false);
    });
});
