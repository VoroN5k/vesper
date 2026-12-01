import type { Socket } from 'socket.io-client';
import {useState, useEffect, useCallback, useRef} from 'react';
import api from '@/src/lib/axios';
import { useAuthStore } from '@/src/store/useAuthStore';
import { Conversation, Message } from '@/src/types/conversation.types';
import { asServerMessage, previewText, toPreviewText } from "@/src/lib/v4/messageView";
import { applyInboxEvent, newestVisible, previewFor } from "@/src/lib/v4/previews";
import { loadLatestPayload } from "@/src/lib/cryptoDb";
import { inboxFor, useMessaging } from "@/src/hooks/useMessaging";
import { useInbox } from "@/src/hooks/useInbox";

const PAGE_SIZE = 20;

export const useConversations = (socket: Socket | null, activeConversationId?: number) => {
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [isLoading,     setIsLoading]     = useState(false);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [hasMore,       setHasMore]       = useState(false);
    // True after the first successful fetch: until then an empty list says nothing about a chat id.
    const [hasLoaded,     setHasLoaded]     = useState(false);
    const accessToken = useAuthStore((s) => s.accessToken);
    const currentUserId = useAuthStore((s) => s.user?.id);
    const currentUserIdRef = useRef(currentUserId);
    useEffect(() => { currentUserIdRef.current = currentUserId; }, [currentUserId]);

    const fetchInProgressRef = useRef(false);

    const activeConvIdRef = useRef<number | undefined>(activeConversationId);
    const messenger = useMessaging();
    const messengerRef = useRef(messenger);
    useEffect(() => { messengerRef.current = messenger; }, [messenger]);
    useEffect(() => { activeConvIdRef.current = activeConversationId; }, [activeConversationId]);

    // Background inbox (plan 5c): catch-up, key repair, previews of chats that are not open.
    useInbox(socket, messenger, conversations);
    useEffect(() => {
        const inbox = inboxFor(messenger)?.inbox;
        if (!inbox) return;
        return inbox.subscribe((e) => setConversations((prev) => applyInboxEvent(prev, e)));
    }, [messenger]);

    const convsRef = useRef<Conversation[]>([]);
    useEffect(() => { convsRef.current = conversations; }, [conversations]);

    // Track how many we've loaded for "load more"
    const loadedCountRef = useRef(0);

    // Sidebar preview: channel text; nothing readable for other chats until v4 (M2 plan 5).
    const decryptLastMessage = useCallback(async (conv: Conversation): Promise<Conversation> => {
        if (!conv.lastMessage?.content) return conv;
        const content = await previewFor(conv.lastMessage, conv.type, conv.id, loadLatestPayload) ?? '';
        return { ...conv, lastMessage: { ...conv.lastMessage, content } };
    }, []);

    // Fetch initial page
    const fetchConversations = useCallback(async () => {
        if (fetchInProgressRef.current) return;
        fetchInProgressRef.current = true;
        setIsLoading(true);

        try {
            const [mainRes, archivedRes] = await Promise.all([
                api.get<{ conversations: Conversation[]; hasMore: boolean }>(
                    `/conversations?skip=0&take=${PAGE_SIZE}`,
                ),
                api.get<{ conversations: Conversation[]; hasMore: boolean }>(
                    `/conversations?skip=0&take=50&archived=true`,
                ),
            ]);

            const all = [
                ...mainRes.data.conversations,
                ...archivedRes.data.conversations,
            ];

            const decrypted = await Promise.all(all.map(decryptLastMessage));
            setConversations(decrypted);
            setHasMore(mainRes.data.hasMore);
            setHasLoaded(true);
            loadedCountRef.current = mainRes.data.conversations.length;
        } catch (e) {
            console.error('fetchConversations:', e);
        } finally {
            setIsLoading(false);
            fetchInProgressRef.current = false;
        }
    }, [decryptLastMessage]);

    // Load next page
    const loadMore = useCallback(async () => {
        if (isLoadingMore || !hasMore) return;
        setIsLoadingMore(true);
        try {
            const skip = loadedCountRef.current;
            const res  = await api.get<{ conversations: Conversation[]; hasMore: boolean }>(
                `/conversations?skip=${skip}&take=${PAGE_SIZE}`,
            );
            const decrypted = await Promise.all(res.data.conversations.map(decryptLastMessage));
            setConversations(prev => {
                // Deduplicate by id
                const existingIds = new Set(prev.map(c => c.id));
                const fresh = decrypted.filter(c => !existingIds.has(c.id));
                return [...prev, ...fresh];
            });
            setHasMore(res.data.hasMore);
            loadedCountRef.current += decrypted.length;
        } catch (e) {
            console.error('loadMore conversations:', e);
        } finally {
            setIsLoadingMore(false);
        }
    }, [isLoadingMore, hasMore, decryptLastMessage]);

    // 1. Завантажуємо одразу коли є токен
    useEffect(() => {
        if (!accessToken) return;
        fetchConversations();
    }, [accessToken]); // eslint-disable-line react-hooks/exhaustive-deps

    // Socket events
    useEffect(() => {
        if (!socket) return;

        const onMessage = async (msg: Message) => {
            const isOwnMessage = String(msg.senderId) === String(currentUserId);
            const targetConv = convsRef.current.find((cv) => cv.id === msg.conversationId);
            if (!targetConv) {
                fetchConversations();
                return;
            }

            // The background inbox decrypts every chat's messages once, in order (plan 5c);
            // the open chat reports its preview through onConversationUpdate.
            const isActive = msg.conversationId === activeConvIdRef.current;
            let plainContent = toPreviewText(msg.content ?? '', targetConv.type) ?? '';
            let waiting = false;
            const inbox = inboxFor(messengerRef.current)?.inbox;
            if (!isActive && targetConv.type !== 'CHANNEL' && inbox && msg.id) {
                const e = await inbox.push({ id: targetConv.id, type: targetConv.type }, asServerMessage(msg));
                plainContent = previewText(e.shown) ?? '';
                waiting = e.state === 'waiting';
            }

            setConversations((prev) =>
                prev.map((c) => {
                    if (c.id !== msg.conversationId) return c;
                    if (isActive && c.lastMessage?.id === msg.id && c.lastMessage?.content) {
                        return { ...c, updatedAt: msg.createdAt as string };
                    }
                    const isNewer = !c.lastMessage || new Date(msg.createdAt).getTime() >= new Date(c.lastMessage.createdAt).getTime();
                    return {
                        ...c,
                        lastMessage: isNewer ? {
                            id:        msg.id!,
                            content:   plainContent,
                            ...(waiting ? { _decryptState: 'waiting' as const } : {}),
                            senderId:  Number(msg.senderId),
                            createdAt: msg.createdAt as string,
                            fileUrl:   msg.fileUrl  ?? null,
                        } : c.lastMessage,
                        unreadCount: isOwnMessage || msg.conversationId === activeConvIdRef.current
                            ? c.unreadCount
                            : c.unreadCount + 1,
                        updatedAt: isNewer ? (msg.createdAt as string) : c.updatedAt,
                    };
                }).sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
            );
        };

        const onEdited = async (data: {
            messageId: number; content: string;
            editedAt: string; conversationId: number; senderId?: number;
        }) => {
            const targetConv = convsRef.current.find((c) => c.id === data.conversationId);
            if (!targetConv || targetConv.lastMessage?.id !== data.messageId) return;

            if (data.conversationId === activeConvIdRef.current) return; // the open chat reports it
            const plainContent = await previewFor({ id: data.messageId, content: data.content ?? '', senderId: targetConv.lastMessage.senderId }, targetConv.type, targetConv.id, loadLatestPayload) ?? '';

            setConversations((prev) =>
                prev.map((c) =>
                    c.id !== data.conversationId ? c : {
                        ...c,
                        lastMessage: { ...c.lastMessage!, content: plainContent },
                    }
                )
            );
        };

        const onUserStatus = (data: { userId: number; isOnline: boolean }) => {
            // The server also announces our own sockets (e.g. a reconnect after the tab slept). We are
            // a member of every direct chat, so applying it would mark every partner online.
            if (data.userId === currentUserIdRef.current) return;
            setConversations((prev) =>
                prev.map((c) => {
                    if (c.type !== 'DIRECT') return c;
                    if (!c.members.some((m) => m.userId === data.userId)) return c;
                    return {
                        ...c,
                        isOnline: data.isOnline,
                        members: c.members.map((m) =>
                            m.userId === data.userId
                                ? { ...m, user: { ...m.user, isOnline: data.isOnline } }
                                : m,
                        ),
                    };
                }),
            );
        };

        // The last message went away (deleted or self-destructed): show the one before it,
        // as a reload would, instead of an empty preview.
        const onDeleted = async (data: { messageId: number; conversationId: number }) => {
            const conv = convsRef.current.find(c => c.id === data.conversationId);
            if (!conv || conv.lastMessage?.id !== data.messageId) return;
            let lastMessage: Conversation['lastMessage'] = null;
            try {
                const res = await api.get(`/conversations/${conv.id}/messages`);
                const list: Message[] = Array.isArray(res.data) ? res.data : res.data.messages;
                const prev = newestVisible(list.filter(m => m.id !== data.messageId));
                if (prev?.id) {
                    lastMessage = {
                        id: Number(prev.id), content: prev.content ?? '', senderId: Number(prev.senderId),
                        createdAt: String(prev.createdAt), fileUrl: prev.fileUrl ?? null,
                    };
                    lastMessage = (await decryptLastMessage({ ...conv, lastMessage })).lastMessage;
                }
            } catch { /* keep the empty preview */ }
            setConversations(prevConvs => prevConvs.map(c =>
                c.id === data.conversationId && c.lastMessage?.id === data.messageId ? { ...c, lastMessage } : c));
        };

        const onAdded = (data?: { conversationId: number }) => {
            fetchConversations();
            if (data?.conversationId) socket.emit('joinConversation', { conversationId: data.conversationId });
        };

        // Removed from a group (or left it): the server has already taken us out of the room.
        const onRemoved = (data?: { conversationId: number }) => {
            if (!data?.conversationId) return;
            setConversations(prev => prev.filter(c => c.id !== data.conversationId));
        };

        const onPinned = (data: { conversationId: number; pinnedMessageId: number; pinnedMessage: Conversation['pinnedMessage'] }) => {
            setConversations(prev => prev.map(c =>
                c.id !== data.conversationId ? c : {
                    ...c,
                    pinnedMessageId: data.pinnedMessageId,
                    pinnedMessage:   data.pinnedMessage,
                }
            ));
        };

        const onUnpinned = (data: { conversationId: number }) => {
            setConversations(prev => prev.map(c =>
                c.id !== data.conversationId ? c : { ...c, pinnedMessageId: null, pinnedMessage: null }
            ));
        };

        socket.on('onMessage',           onMessage);
        socket.on('messageEdited',       onEdited);
        socket.on('userStatusChanged',   onUserStatus);
        socket.on('messageDeleted',      onDeleted);
        socket.on('addedToConversation', onAdded);
        socket.on('removedFromConversation', onRemoved);
        socket.on('messagePinned',       onPinned);
        socket.on('messageUnpinned',     onUnpinned);

        return () => {
            socket.off('onMessage',           onMessage);
            socket.off('messageEdited',       onEdited);
            socket.off('userStatusChanged',   onUserStatus);
            socket.off('messageDeleted',      onDeleted);
            socket.off('addedToConversation', onAdded);
            socket.off('removedFromConversation', onRemoved);
            socket.off('messagePinned',       onPinned);
            socket.off('messageUnpinned',     onUnpinned);
        };
    }, [socket, fetchConversations]); // eslint-disable-line react-hooks/exhaustive-deps

    const markConversationRead = useCallback((conversationId: number) => {
        setConversations((prev) =>
            prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c)),
        );
    }, []);

    const addConversation = useCallback((conv: Conversation) => {
        setConversations((prev) => {
            if (prev.some((c) => c.id === conv.id)) return prev;
            loadedCountRef.current += 1;
            return [conv, ...prev];
        });
    }, []);

    const updateConversation = useCallback((updated: Partial<Conversation> & { id: number }) => {
        setConversations((prev) =>
            prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
        );
    }, []);

    return {
        conversations,
        isLoading,
        isLoadingMore,
        hasMore,
        hasLoaded,
        fetchConversations,
        loadMore,
        markConversationRead,
        addConversation,
        updateConversation,
    };
};