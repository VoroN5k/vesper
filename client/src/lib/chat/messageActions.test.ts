import { describe, expect, it } from 'vitest';
import type { Message } from '@/src/types/conversation.types';
import { EDIT_WINDOW_MS } from '@/src/lib/chatFormatters';
import {
    MAX_SELECTION, canDeleteMessage, menuStillValid, messageActions, selectionSummary, type ActionContext,
} from './messageActions';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const ME = 1;

const msg = (over: Partial<Message> = {}): Message => ({
    id: 10, content: 'hi', senderId: ME, conversationId: 5, createdAt: new Date(NOW - 60_000).toISOString(),
    isRead: true, deletedAt: null, editSeq: 0, _payload: { v: 1, t: 'text', body: 'hi' }, ...over,
});
const ctx = (over: Partial<ActionContext> = {}): ActionContext => ({
    currentUserId: ME, convType: 'DIRECT', myRole: 'MEMBER', canPost: true, now: NOW, ...over,
});

describe('messageActions', () => {
    it('own fresh text in a DM: reply, edit, copy, forward, select, delete — in spec order', () => {
        expect(messageActions(msg(), ctx())).toEqual(['reply', 'edit', 'copy', 'forward', 'select', 'delete']);
    });

    it("someone else's text in a DM: no edit, no delete", () => {
        expect(messageActions(msg({ senderId: 2 }), ctx())).toEqual(['reply', 'copy', 'forward', 'select']);
    });

    it('a deleted message offers nothing', () => {
        expect(messageActions(msg({ deletedAt: new Date(NOW).toISOString() }), ctx())).toEqual([]);
    });

    it('an optimistic message (no id yet) offers nothing', () => {
        expect(messageActions(msg({ id: undefined }), ctx())).toEqual([]);
    });

    it('edit disappears after the edit window', () => {
        const old = msg({ createdAt: new Date(NOW - EDIT_WINDOW_MS - 1).toISOString() });
        expect(messageActions(old, ctx())).not.toContain('edit');
    });

    it('edit and copy only for text', () => {
        const gif = msg({ _payload: { v: 1, t: 'gif', id: 'abc' } });
        const a = messageActions(gif, ctx());
        expect(a).not.toContain('edit');
        expect(a).not.toContain('copy');
    });

    it('no reply where the user cannot post (channel member)', () => {
        expect(messageActions(msg({ senderId: 2 }), ctx({ convType: 'CHANNEL', canPost: false }))).not.toContain('reply');
    });

    it('a call record can be replied to and deleted, but not copied, edited or forwarded', () => {
        const call = msg({ _payload: { v: 1, t: 'call', kind: 'audio', outcome: 'answered', dur: 9 } });
        expect(messageActions(call, ctx())).toEqual(['reply', 'select', 'delete']);
    });

    it('no forward for self-destructing or unreadable messages', () => {
        expect(messageActions(msg({ _payload: { v: 1, t: 'text', body: 'x', ttl: 30 } }), ctx())).not.toContain('forward');
        expect(messageActions(msg({ _payload: undefined, _undecryptable: true }), ctx())).not.toContain('forward');
    });

    it('pin only for group/channel owners and admins', () => {
        expect(messageActions(msg(), ctx({ convType: 'GROUP', myRole: 'ADMIN' }))).toContain('pin');
        expect(messageActions(msg(), ctx({ convType: 'GROUP', myRole: 'MEMBER' }))).not.toContain('pin');
        expect(messageActions(msg(), ctx({ convType: 'DIRECT', myRole: 'OWNER' }))).not.toContain('pin');
    });
});

describe('canDeleteMessage', () => {
    it("an admin may delete a member's message in a group, not in a DIRECT chat", () => {
        expect(canDeleteMessage(msg({ senderId: 2 }), ctx({ convType: 'GROUP', myRole: 'ADMIN' }))).toBe(true);
        expect(canDeleteMessage(msg({ senderId: 2 }), ctx({ convType: 'CHANNEL', myRole: 'OWNER' }))).toBe(true);
        expect(canDeleteMessage(msg({ senderId: 2 }), ctx({ convType: 'DIRECT', myRole: 'OWNER' }))).toBe(false);
        expect(canDeleteMessage(msg({ senderId: 2 }), ctx({ convType: 'GROUP', myRole: 'MEMBER' }))).toBe(false);
    });

    it('senderId may arrive as a string', () => {
        expect(canDeleteMessage(msg({ senderId: String(ME) }), ctx())).toBe(true);
    });
});

describe('selectionSummary', () => {
    it('the cap is 30', () => {
        expect(MAX_SELECTION).toBe(30);
    });

    it("blocks delete with not_yours when one message is someone else's and I am a member", () => {
        expect(selectionSummary([msg(), msg({ id: 11, senderId: 2 })], ctx({ convType: 'GROUP' })))
            .toEqual({ canForward: true, canDelete: false, deleteBlockedReason: 'not_yours' });
    });

    it('forbids forward when one message self-destructs', () => {
        const s = selectionSummary([msg(), msg({ id: 11, _payload: { v: 1, t: 'text', body: 'x', ttl: 30 } })], ctx());
        expect(s.canForward).toBe(false);
        expect(s.canDelete).toBe(true);
    });

    it('an empty selection can do nothing', () => {
        expect(selectionSummary([], ctx())).toEqual({ canForward: false, canDelete: false, deleteBlockedReason: null });
    });
});

describe('menuStillValid', () => {
    it('same message stays valid', () => {
        expect(menuStillValid(msg(), msg())).toBe(true);
    });

    it('deleted, gone or edited closes the menu', () => {
        expect(menuStillValid(msg(), msg({ deletedAt: new Date(NOW).toISOString() }))).toBe(false);
        expect(menuStillValid(msg(), undefined)).toBe(false);
        expect(menuStillValid(msg(), msg({ editSeq: 1 }))).toBe(false);
    });
});
