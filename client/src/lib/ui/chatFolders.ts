import type { Conversation, ConversationType } from '@/src/types/conversation.types';

export const FOLDERS = ['all', 'direct', 'groups', 'channels'] as const;
export type Folder = (typeof FOLDERS)[number];

const FOLDER_TYPE: Record<Exclude<Folder, 'all'>, ConversationType> = {
    direct: 'DIRECT',
    groups: 'GROUP',
    channels: 'CHANNEL',
};

function inFolder(c: Conversation, folder: Folder): boolean {
    return folder === 'all' || c.type === FOLDER_TYPE[folder];
}

/** Non-archived conversations of a folder, in the given order. Saved Messages is a DIRECT chat. */
export function filterByFolder(convs: readonly Conversation[], folder: Folder): Conversation[] {
    return convs.filter(c => !c.isArchived && inFolder(c, folder));
}

/** Number of non-archived conversations with unread messages, per folder. */
export function folderUnreadCounts(convs: readonly Conversation[]): Record<Folder, number> {
    const counts: Record<Folder, number> = { all: 0, direct: 0, groups: 0, channels: 0 };
    for (const c of convs) {
        if (c.isArchived || !(c.unreadCount > 0)) continue;
        for (const f of FOLDERS) if (inFolder(c, f)) counts[f]++;
    }
    return counts;
}
