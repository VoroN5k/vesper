'use client';

import { useCallback } from 'react';
import type { Socket } from 'socket.io-client';
import { newClientMsgId } from '@/src/lib/v4/binding';
import { encodeChannelPayload } from '@/src/lib/v4/channelContent';
import { forwardPayload } from '@/src/lib/v4/forward';
import type { Messenger } from '@/src/lib/v4/messenger';
import type { Conversation, Message } from '@/src/types/conversation.types';

const ANSWER_TIMEOUT_MS = 10_000;

/** Resolves true on the server's echo of `clientMsgId`, false on its failure or after a timeout. */
function serverAnswer(socket: Socket, clientMsgId: string): Promise<boolean> {
    return new Promise((resolve) => {
        const done = (ok: boolean) => {
            clearTimeout(timer);
            socket.off('onMessage', onEcho);
            socket.off('messageFailed', onFailed);
            resolve(ok);
        };
        const onEcho = (m: { clientMsgId?: unknown }) => { if (m?.clientMsgId === clientMsgId) done(true); };
        const onFailed = (f: { clientMsgId?: unknown }) => { if (f?.clientMsgId === clientMsgId) done(false); };
        const timer = setTimeout(() => done(false), ANSWER_TIMEOUT_MS);
        socket.on('onMessage', onEcho);
        socket.on('messageFailed', onFailed);
    });
}

/**
 * Forwarding (M2 design §7, plan 5b §7): the decrypted payload is sent again as a new
 * message in the target chat, sealed for that chat's members. Files are not re-uploaded:
 * the new message references the same fileUrl (the server checks the forwarder can read
 * the original). Self-destructing messages are never forwarded.
 */
export function useForward(messenger: Messenger | null, socket: Socket | null) {
    const forward = useCallback(async (msg: Message, target: Conversation): Promise<boolean> => {
        const original = msg._payload;
        if (!original || original.t === 'call' || original.ttl !== undefined || msg.deletedAt || !socket?.connected) return false;
        const payload = forwardPayload(original, msg.sender?.nickname ?? '');
        const fileUrl = payload.t === 'file' && msg.fileUrl ? msg.fileUrl : undefined;
        if (payload.t === 'file' && !fileUrl) return false;

        let sendPayload: Record<string, unknown>;
        if (target.type === 'CHANNEL') {
            // p2 even for text, so the "forwarded from" label survives in the public post.
            sendPayload = { conversationId: target.id, clientMsgId: newClientMsgId(), content: encodeChannelPayload(payload) };
        } else {
            if (!messenger) return false;
            try {
                sendPayload = { ...await messenger.prepareSend({ id: target.id, type: target.type }, payload) };
            } catch {
                return false;
            }
        }
        // Success only once the server stored it (it may refuse: channel role, file access).
        const answer = serverAnswer(socket, String(sendPayload.clientMsgId));
        socket.emit('sendMessage', fileUrl ? { ...sendPayload, fileUrl } : sendPayload);
        return answer;
    }, [messenger, socket]);

    return { forward };
}
