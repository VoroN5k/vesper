import { describe, expect, it } from 'vitest';
import { buildNavSearch, navPath, parseNavState, resolveOpenConversation, type NavState } from './navState';

describe('parseNavState', () => {
    it('reads an open chat', () => {
        expect(parseNavState('?c=42')).toEqual({ tab: 'chats', convId: 42, section: null });
    });

    it.each(['?c=abc', '?c=-1', '?c=0', '?c=1e3', '?c=01', '?c=99999999999999999999', '?c=', '?c= 5', '?c=5.0'])(
        'rejects hostile c %s', (search) => {
            expect(parseNavState(search).convId).toBeNull();
        });

    it('takes the first c when repeated', () => {
        expect(parseNavState('?c=4&c=5').convId).toBe(4);
    });

    it('reads settings sections only on the settings tab', () => {
        expect(parseNavState('?tab=settings&s=devices')).toEqual({ tab: 'settings', convId: null, section: 'devices' });
        expect(parseNavState('?tab=chats&s=devices').section).toBeNull();
        expect(parseNavState('?tab=settings&s=admin').section).toBeNull();
    });

    it('defaults unknown tabs to chats', () => {
        expect(parseNavState('?tab=admin').tab).toBe('chats');
        expect(parseNavState('').tab).toBe('chats');
    });

    it('an open chat keeps the tab next to it (desktop: settings on the left, chat on the right)', () => {
        expect(parseNavState('?c=5&tab=settings&s=devices')).toEqual({ tab: 'settings', convId: 5, section: 'devices' });
        expect(parseNavState('?tab=contacts&c=5')).toEqual({ tab: 'contacts', convId: 5, section: null });
    });

    it('a hostile c next to a tab drops only the chat', () => {
        expect(parseNavState('?tab=contacts&c=abc')).toEqual({ tab: 'contacts', convId: null, section: null });
    });

    it('round-trips every valid state', () => {
        const states: NavState[] = [
            { tab: 'chats', convId: null, section: null },
            { tab: 'chats', convId: 7, section: null },
            { tab: 'contacts', convId: null, section: null },
            { tab: 'settings', convId: null, section: null },
            { tab: 'settings', convId: null, section: '2fa' },
            { tab: 'contacts', convId: 7, section: null },
            { tab: 'settings', convId: 7, section: 'devices' },
        ];
        for (const s of states) expect(parseNavState(buildNavSearch(s))).toEqual(s);
    });

    it('the root list has an empty search', () => {
        expect(buildNavSearch({ tab: 'chats', convId: null, section: null })).toBe('');
    });
});

describe('resolveOpenConversation', () => {
    const loaded = { loading: false, hasLoaded: true, hasMore: false };

    it('an id is not invalid before the first load finishes', () => {
        // Initial render: not loading yet, nothing fetched (token still refreshing, or the fetch failed).
        expect(resolveOpenConversation(5, [], { loading: false, hasLoaded: false, hasMore: false }))
            .toEqual({ conv: null, invalid: false });
        expect(resolveOpenConversation(5, [], { loading: true, hasLoaded: false, hasMore: false }))
            .toEqual({ conv: null, invalid: false });
    });

    it('keeps the open chat while the list refetches', () => {
        const conv = { id: 5 };
        expect(resolveOpenConversation(5, [conv], { loading: true, hasLoaded: true, hasMore: false }))
            .toEqual({ conv, invalid: false });
    });

    it('marks an id the user does not have as invalid once the whole list is loaded', () => {
        expect(resolveOpenConversation(5, [{ id: 6 }], loaded)).toEqual({ conv: null, invalid: true });
    });

    it('an id beyond the loaded pages is unknown, not invalid', () => {
        expect(resolveOpenConversation(5, [{ id: 6 }], { ...loaded, hasMore: true }))
            .toEqual({ conv: null, invalid: false });
    });

    it('waits for a refetch before calling a missing id invalid', () => {
        expect(resolveOpenConversation(5, [{ id: 6 }], { ...loaded, loading: true }))
            .toEqual({ conv: null, invalid: false });
    });

    it('opens archived chats too', () => {
        const conv = { id: 5, isArchived: true };
        expect(resolveOpenConversation(5, [conv], loaded)).toEqual({ conv, invalid: false });
    });

    it('no id is neither open nor invalid', () => {
        expect(resolveOpenConversation(null, [{ id: 1 }], loaded)).toEqual({ conv: null, invalid: false });
    });
});

describe('navPath', () => {
    const root: NavState = { tab: 'chats', convId: null, section: null };

    it('the root is just itself', () => {
        expect(navPath(root)).toEqual([root]);
    });

    it('a chat on the chats tab sits on the list', () => {
        expect(navPath({ tab: 'chats', convId: 5, section: null })).toEqual([root, { tab: 'chats', convId: 5, section: null }]);
    });

    it('a chat over a settings section walks back through the section and Settings', () => {
        expect(navPath({ tab: 'settings', convId: 5, section: 'devices' })).toEqual([
            root,
            { tab: 'settings', convId: null, section: null },
            { tab: 'settings', convId: null, section: 'devices' },
            { tab: 'settings', convId: 5, section: 'devices' },
        ]);
    });
});
