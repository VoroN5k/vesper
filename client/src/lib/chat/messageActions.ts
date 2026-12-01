// Which actions a message offers in its menu, and what a multi-selection may do. One place for these
// rules so the menu, the selection bar and the server agree (the server allows deletes by the
// sender, or by an owner/admin in a group or channel: conversations.service.ts deleteMessage).

import type { MemberRole, Message } from '@/src/types/conversation.types';
import { isWithinEditWindow } from '@/src/lib/chatFormatters';

export type MessageAction = 'reply' | 'edit' | 'copy' | 'forward' | 'pin' | 'select' | 'delete';

export interface ActionContext {
    currentUserId: number;
    convType: 'DIRECT' | 'GROUP' | 'CHANNEL';
    myRole: MemberRole | undefined;
    /** False for channel members, who cannot post (and so cannot reply). */
    canPost: boolean;
    now?: number;
}

export const MAX_SELECTION = 30;

const isOwn = (msg: Message, ctx: ActionContext) => String(msg.senderId) === String(ctx.currentUserId);
const isManager = (ctx: ActionContext) => ctx.myRole === 'OWNER' || ctx.myRole === 'ADMIN';
const actionable = (msg: Message) => msg.id !== undefined && !msg.deletedAt;

export function canDeleteMessage(msg: Message, ctx: ActionContext): boolean {
    if (!actionable(msg)) return false;
    return isOwn(msg, ctx) || (ctx.convType !== 'DIRECT' && isManager(ctx));
}

function canForward(msg: Message): boolean {
    // A call record is about this chat's call; forwarding it elsewhere would be a fake record.
    return !!msg._payload && msg._payload.t !== 'call' && msg._payload.ttl === undefined && !msg._undecryptable;
}

export function messageActions(msg: Message, ctx: ActionContext): MessageAction[] {
    if (!actionable(msg)) return [];
    const isText = msg._payload?.t === 'text';
    const out: MessageAction[] = [];
    if (ctx.canPost) out.push('reply');
    if (isOwn(msg, ctx) && isText && isWithinEditWindow(msg.createdAt, ctx.now)) out.push('edit');
    if (isText) out.push('copy');
    if (canForward(msg)) out.push('forward');
    if (ctx.convType !== 'DIRECT' && isManager(ctx)) out.push('pin');
    out.push('select');
    if (canDeleteMessage(msg, ctx)) out.push('delete');
    return out;
}

export function selectionSummary(msgs: Message[], ctx: ActionContext): {
    canForward: boolean; canDelete: boolean; deleteBlockedReason: 'not_yours' | null;
} {
    if (msgs.length === 0) return { canForward: false, canDelete: false, deleteBlockedReason: null };
    const canDelete = msgs.every(m => canDeleteMessage(m, ctx));
    return {
        canForward: msgs.every(canForward),
        canDelete,
        deleteBlockedReason: canDelete ? null : 'not_yours',
    };
}

/** An open menu stays valid only while its message is unchanged and still there. */
export function menuStillValid(prev: Message, next: Message | undefined): boolean {
    if (!next || next.deletedAt) return false;
    return (next.editSeq ?? 0) === (prev.editSeq ?? 0);
}
