import { describe, expect, it } from 'vitest';
import { escapeTarget } from './escape';

const none = { overlayOpen: false, selecting: false, editing: false, replying: false, searching: false };

describe('escapeTarget', () => {
    it('an open overlay (menu, confirm, forward) handles Escape itself: the chat does nothing', () => {
        expect(escapeTarget({ ...none, overlayOpen: true, selecting: true, editing: true })).toBe('none');
    });

    it('closes the innermost chat state first: selection, then edit, then reply, then search', () => {
        expect(escapeTarget({ ...none, selecting: true, editing: true })).toBe('selection');
        expect(escapeTarget({ ...none, editing: true, replying: true })).toBe('edit');
        expect(escapeTarget({ ...none, replying: true, searching: true })).toBe('reply');
        expect(escapeTarget({ ...none, searching: true })).toBe('search');
        expect(escapeTarget(none)).toBe('none');
    });
});
