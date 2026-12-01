// Navigation state of the chat shell, kept in the URL (`/chat?c=<id>` or `?tab=…&s=…`) so reload
// and the browser Back button work. The query string is hostile input: everything is allowlisted.

export const TABS = ['chats', 'contacts', 'settings'] as const;
export type Tab = (typeof TABS)[number];

export const SETTINGS_SECTIONS = ['status', 'appearance', 'security', '2fa', 'devices', 'notifications', 'account'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export interface NavState {
    tab: Tab;
    convId: number | null;
    section: SettingsSection | null;
}

export const ROOT_NAV: Readonly<NavState> = Object.freeze({ tab: 'chats', convId: null, section: null });

const CONV_ID = /^[1-9]\d{0,15}$/;

function oneOf<T extends string>(list: readonly T[], v: string | null): v is T {
    return v !== null && (list as readonly string[]).includes(v);
}

function parseConvId(c: string | null): number | null {
    if (c === null || !CONV_ID.test(c)) return null;
    const id = Number(c);
    return Number.isSafeInteger(id) ? id : null;
}

// The tab and the open chat are independent: on desktop a tab's screen sits on the left and the
// chat stays on the right; on mobile the chat covers the tab it was opened over.
export function parseNavState(search: string): NavState {
    const params = new URLSearchParams(search);
    const convId = parseConvId(params.get('c'));
    const tabRaw = params.get('tab');
    const tab: Tab = oneOf(TABS, tabRaw) ? tabRaw : 'chats';
    const s = params.get('s');
    const section = tab === 'settings' && oneOf(SETTINGS_SECTIONS, s) ? s : null;
    return { tab, convId, section };
}

export function buildNavSearch(state: NavState): string {
    const params = new URLSearchParams();
    if (state.convId !== null) params.set('c', String(state.convId));
    if (state.tab !== 'chats') params.set('tab', state.tab);
    if (state.tab === 'settings' && state.section) params.set('s', state.section);
    const search = params.toString();
    return search ? `?${search}` : '';
}

export function sameNav(a: NavState, b: NavState): boolean {
    return a.tab === b.tab && a.convId === b.convId && a.section === b.section;
}

/**
 * The screens Back walks through from `nav` to the root list, root first and `nav` last: a deep
 * link gets the same history as clicking there (list → tab → section → chat).
 */
export function navPath(nav: NavState): NavState[] {
    const chain: NavState[] = [nav];
    const push = (next: NavState) => { if (!sameNav(next, chain[0])) chain.unshift(next); };
    if (nav.convId !== null) push({ ...nav, convId: null });
    if (chain[0].section !== null) push({ ...chain[0], section: null });
    push(ROOT_NAV);
    return chain;
}

export interface ListStatus {
    /** A fetch is running (the first one or a refetch). */
    loading: boolean;
    /** At least one fetch has finished successfully. */
    hasLoaded: boolean;
    /** The server has more pages than the client has loaded. */
    hasMore: boolean;
}

/**
 * Picks the open conversation from the user's own list. The id is always looked up, so a refetch
 * keeps the chat open. It is invalid only when the complete list is loaded and it is not there:
 * before the first load, during a refetch, or with pages still unloaded it is just "not open (yet)".
 */
export function resolveOpenConversation<T extends { id: number }>(
    convId: number | null, conversations: readonly T[], status: ListStatus,
): { conv: T | null; invalid: boolean } {
    if (convId === null) return { conv: null, invalid: false };
    const conv = conversations.find(c => c.id === convId) ?? null;
    const complete = status.hasLoaded && !status.loading && !status.hasMore;
    return { conv, invalid: conv === null && complete };
}
