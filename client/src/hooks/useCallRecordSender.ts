'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { Socket } from 'socket.io-client';
import type { Messenger } from '@/src/lib/v4/messenger';
import type { CallPayload } from '@/src/lib/v4/payload';
import type { Conversation } from '@/src/types/conversation.types';

/**
 * Sends the record of an outgoing call into its chat: an ordinary E2E message with a `call`
 * payload, sealed for the chat's devices, so the server never learns more than it already does
 * from the signaling. Best effort: a record that cannot be sealed is dropped.
 */
export function useCallRecordSender(socket: Socket | null, messenger: Messenger | null, conversations: Conversation[]) {
    const convsRef = useRef(conversations);
    useEffect(() => { convsRef.current = conversations; }, [conversations]);

    return useCallback(async (conversationId: number, record: CallPayload): Promise<void> => {
        const conv = convsRef.current.find(c => c.id === conversationId);
        if (!conv || conv.type === 'CHANNEL' || !messenger || !socket?.connected) return;
        try {
            const sealed = await messenger.prepareSend({ id: conv.id, type: conv.type }, record);
            socket.emit('sendMessage', sealed);
        } catch {
            // No devices to seal for, or a key change waiting for the user: no record, nothing else breaks.
        }
    }, [socket, messenger]);
}
