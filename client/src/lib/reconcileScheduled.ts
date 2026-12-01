import type { Message } from '@/src/types/conversation.types';

export interface ReconcileResult {
    messages: Message[];
    /** Plaintext recovered from the optimistic copy, or null if none matched. */
    plaintext: string | null;
}

/**
 * Merges a `messageScheduled` echo from the server into the message list.
 *
 * When this device sent the message, the list already holds an optimistic copy
 * (no id, plaintext content, ciphertext in `_pendingCipher`). That copy is
 * replaced in place by the server message, keeping the plaintext, so the user
 * sees one message instead of two. Otherwise the server message is appended
 * and the caller decrypts it.
 */
export function reconcileScheduledMessage(
    prev: Message[],
    serverMsg: Message,
    currentUserId: number | string | null | undefined,
): ReconcileResult {
    if (serverMsg.id != null && prev.some(m => m.id === serverMsg.id)) {
        return { messages: prev, plaintext: null };
    }

    const isOwn = currentUserId != null && String(serverMsg.senderId) === String(currentUserId);
    const idx = isOwn
        ? prev.findIndex(m =>
            !m.id &&
            String(m.senderId) === String(currentUserId) &&
            m._pendingCipher === serverMsg.content)
        : -1;

    if (idx === -1) {
        return { messages: [...prev, serverMsg], plaintext: null };
    }

    const plaintext = prev[idx].content;
    const next = prev.slice();
    next[idx] = {
        ...serverMsg,
        content: plaintext,
        isPending: false,
        _queueId: undefined,
        _pendingCipher: undefined,
    };
    return { messages: next, plaintext };
}
