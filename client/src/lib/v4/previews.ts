// One-line previews (sidebar, pinned bar, reply quotes) for messages that are not decrypted
// in the open chat: channel posts are plain text; v4 messages come only from the local
// payload cache, and only if the cached entry is bound to the same chat, sender and stored
// content (a server-chosen id alone never selects plaintext). The v4 content string itself
// is ciphertext and is never shown.
import type { Conversation, ConversationType, Message } from '@/src/types/conversation.types';
import type { InboxEvent } from './inbox';
import { previewTag } from './cacheTag';
import { decodeChannelContent, decodeChannelPayload } from './channelContent';
import { previewText } from './messageView';
import type { V4Payload } from './payload';

export async function previewFor(
    msg: { id: number; content: string; senderId: number },
    type: ConversationType | undefined,
    conversationId: number,
    loadLatest: (id: number, preview: string) => Promise<V4Payload | null>,
): Promise<string | null> {
    if (type === 'CHANNEL') {
        const text = decodeChannelContent(msg.content ?? '');
        if (text !== null) return text;
        const decoded = decodeChannelPayload(msg.content ?? '');
        return decoded?.ok ? previewText({ ok: true, payload: decoded.payload }) : null;
    }
    if (!msg.content) return null;
    const tag = await previewTag(conversationId, Number(msg.senderId), msg.content);
    const payload = await loadLatest(msg.id, tag).catch(() => null);
    return payload ? previewText({ ok: true, payload }) : null;
}

/** The newest message that is not deleted (the sidebar falls back to it when the last one goes). */
export function newestVisible(messages: Message[]): Message | null {
    for (let i = messages.length - 1; i >= 0; i--) if (!messages[i].deletedAt) return messages[i];
    return null;
}

/**
 * Sidebar update for a background-inbox result (plan 5c): only the chat whose last message
 * it is changes; the same array is returned when nothing does.
 */
export function applyInboxEvent(convs: Conversation[], e: InboxEvent): Conversation[] {
    const i = convs.findIndex((c) => c.id === e.conversationId && c.lastMessage?.id === e.messageId);
    if (i === -1) return convs;
    const last = convs[i].lastMessage!;
    const next = e.state === 'ok'
        ? { ...last, content: previewText(e.shown) ?? '', _decryptState: undefined }
        : { ...last, content: '', _decryptState: e.state === 'waiting' ? 'waiting' as const : undefined };
    const out = [...convs];
    out[i] = { ...convs[i], lastMessage: next };
    return out;
}
