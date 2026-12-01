import { describe, expect, it } from 'vitest';
import type { Conversation } from '@/src/types/conversation.types';
import { filterByFolder, folderUnreadCounts } from './chatFolders';

const c = (id: number, type: Conversation['type'], extra: Partial<Conversation> = {}) =>
    ({ id, type, unreadCount: 0, ...extra }) as Conversation;

const convs = [
    c(1, 'DIRECT', { unreadCount: 14 }),
    c(2, 'DIRECT', { name: 'Saved' }),          // Saved Messages is a DIRECT chat with oneself
    c(3, 'DIRECT', { isArchived: true, unreadCount: 2 }),
    c(4, 'GROUP', { unreadCount: 1 }),
    c(5, 'CHANNEL'),
];

describe('filterByFolder', () => {
    it('all = every non-archived chat in order', () => {
        expect(filterByFolder(convs, 'all').map(x => x.id)).toEqual([1, 2, 4, 5]);
    });
    it('direct includes Saved, excludes archived', () => {
        expect(filterByFolder(convs, 'direct').map(x => x.id)).toEqual([1, 2]);
    });
    it('groups and channels', () => {
        expect(filterByFolder(convs, 'groups').map(x => x.id)).toEqual([4]);
        expect(filterByFolder(convs, 'channels').map(x => x.id)).toEqual([5]);
    });
});

describe('folderUnreadCounts', () => {
    it('counts chats with unread messages, not messages, and skips archived', () => {
        expect(folderUnreadCounts(convs)).toEqual({ all: 2, direct: 1, groups: 1, channels: 0 });
    });
});
