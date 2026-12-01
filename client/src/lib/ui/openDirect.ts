import type { Socket } from 'socket.io-client';
import api from '@/src/lib/axios';
import type { Conversation } from '@/src/types/conversation.types';

export interface DirectTarget {
    nickname: string;
    avatarUrl?: string | null;
    isOnline?: boolean;
}

export function isSavedMessages(conv: Conversation, uid: number | undefined): boolean {
    return uid !== undefined && conv.type === 'DIRECT' && conv.members.length > 0 && conv.members.every(m => m.userId === uid);
}

/**
 * Finds the user's direct chat with `targetUserId` (or Saved Messages when it is the user), or
 * creates it on the server and joins its room. Moved unchanged from the old SideBar.
 */
export async function openDirect(args: {
    targetUserId: number;
    targetUser?: DirectTarget;
    conversations: readonly Conversation[];
    currentUserId: number;
    socket: Socket | null;
}): Promise<{ conv: Conversation; created: boolean }> {
    const { targetUserId, targetUser, conversations, currentUserId, socket } = args;
    const existing = targetUserId === currentUserId
        ? conversations.find(c => isSavedMessages(c, currentUserId))
        : conversations.find(c =>
            c.type === 'DIRECT' &&
            c.members.some(m => m.userId === targetUserId) &&
            c.members.some(m => m.userId === currentUserId));
    if (existing) return { conv: existing, created: false };

    const res = await api.post('/conversations/direct', { targetUserId });
    let conv = res.data as Conversation;
    // The server returns a DIRECT conversation without the computed name/avatar: fill them in.
    if (targetUser && !conv.name) {
        conv = { ...conv, name: targetUser.nickname, avatarUrl: targetUser.avatarUrl ?? null, isOnline: targetUser.isOnline };
    }
    socket?.emit('joinConversation', { conversationId: conv.id });
    return { conv, created: true };
}
