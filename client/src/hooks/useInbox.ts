'use client';

// Starts the background inbox (M2 plan 5c §7.1): catch-up when the account is ready and the
// socket connects (and on every reconnect), catch-up of chats that appear later in the list,
// key-request events, and the history flush when the tab is hidden or closed.
import { useEffect, useRef } from 'react';
import type { Socket } from 'socket.io-client';
import type { Conversation } from '@/src/types/conversation.types';
import type { InboxConv } from '@/src/lib/v4/inbox';
import type { Messenger } from '@/src/lib/v4/messenger';
import { inboxFor, knownConversationList, rememberConversations } from './useMessaging';

const asInboxConv = (c: Conversation): InboxConv | null =>
    c.type === 'DIRECT' || c.type === 'GROUP' ? { id: c.id, type: c.type, lastMessageId: c.lastMessage?.id } : null;

export function useInbox(socket: Socket | null, messenger: Messenger | null, conversations: Conversation[]): void {
    const rt = inboxFor(messenger);
    const inbox = rt?.inbox ?? null;
    const repair = rt?.repair ?? null;
    const seen = useRef(new Set<number>());

    // Remember the chats; catch up those that are new to this inbox while connected.
    useEffect(() => {
        const list = conversations.map(asInboxConv).filter((c): c is InboxConv => c !== null);
        rememberConversations(list);
        if (!inbox || !socket?.connected) return;
        const fresh = list.filter((c) => !seen.current.has(c.id));
        if (fresh.length === 0) return;
        for (const c of fresh) seen.current.add(c.id);
        void inbox.catchUp(fresh).catch(() => undefined);
    }, [conversations, inbox, socket]);

    // Every (re)connect: catch up all known chats; key-request events.
    useEffect(() => {
        if (!inbox || !repair || !socket) return;
        seen.current = new Set();
        const onConnect = () => {
            const list = knownConversationList();
            for (const c of list) seen.current.add(c.id);
            void inbox.catchUp(list).catch(() => undefined);
        };
        const onRequested = () => { void repair.answerIncoming().catch(() => 0); };
        const onAnswered = (e: { conversationId?: unknown; deviceId?: unknown }) => {
            if (e?.deviceId !== messenger?.deviceId) return;
            void inbox.settle();
        };
        const onDisconnect = () => inbox.disconnected();
        if (socket.connected) onConnect();
        socket.on('connect', onConnect);
        socket.on('keyRequested', onRequested);
        socket.on('keyAnswered', onAnswered);
        socket.on('disconnect', onDisconnect);
        return () => {
            socket.off('disconnect', onDisconnect);
            socket.off('connect', onConnect);
            socket.off('keyRequested', onRequested);
            socket.off('keyAnswered', onAnswered);
        };
    }, [inbox, repair, socket, messenger]);

    // Queued history envelopes leave before the tab is hidden or closed (keepalive).
    useEffect(() => {
        if (!messenger) return;
        const flush = () => { void messenger.flushAll({ keepalive: true }).catch(() => undefined); };
        const onVisibility = () => { if (document.visibilityState === 'hidden') void messenger.flushAll().catch(() => undefined); };
        window.addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.removeEventListener('pagehide', flush);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [messenger]);
}
