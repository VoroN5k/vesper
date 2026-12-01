import type { Socket } from 'socket.io-client';
import { useState, useEffect, useCallback, useRef } from 'react';
import api from '@/src/lib/axios';
import { Message, Reaction, ConversationType, QueuedMessage } from '@/src/types/conversation.types';
import { useOfflineQueue } from './useOfflineQueue';
import { reconcileScheduledMessage } from '@/src/lib/reconcileScheduled';
import { getErrorName } from '@/src/lib/errors';
import { newClientMsgId } from '@/src/lib/v4/binding';
import { encodeChannelPayload, encodeChannelText } from '@/src/lib/v4/channelContent';
import { expiryDeadline } from '@/src/lib/v4/expiry';
import { UNSAFE_NAME_CHARS, type FilePayload, type GifPayload, type StickerPayload, type Ttl, type V4Payload } from '@/src/lib/v4/payload';
import { encryptAttachment, releaseAttachment, uploadAttachment } from '@/src/lib/attachments';
import { baseMime, imageMeta, voiceFileName, voiceMeta } from '@/src/lib/attachmentMeta';
import { compressImage } from '@/src/lib/compressImage';
import { mimeFromFileName } from '@/src/lib/uploadFile';
import { asServerMessage, toDisplayMessage } from '@/src/lib/v4/messageView';
import { previewFor } from '@/src/lib/v4/previews';
import { forgetPayload, loadLatestPayload, markPayloadExpiry } from '@/src/lib/cryptoDb';
import { NoRecipientDevices, type ConvRef, type Messenger } from '@/src/lib/v4/messenger';
import { UserIdentityChangedError } from '@/src/lib/v4/directory';
import type { DecryptState, Inbox } from '@/src/lib/v4/inbox';
import { applyResync, fetchChatResync, resyncStart } from '@/src/lib/chatResync';

const HISTORY_FLUSH_DELAY_MS = 2500;
/** setTimeout cannot wait longer; later deadlines are scheduled again on a later load. */
const MAX_TIMER_MS = 2_147_483_647;
const UNSAFE_NAME_GLOBAL = new RegExp(UNSAFE_NAME_CHARS.source, 'gu');

/** What the composer can attach (plan 5b design §7). */
export type AttachmentInput =
    | { kind: 'file'; file: File }
    | { kind: 'voice'; blob: Blob; mime: string; duration: number; waveform: number[] }
    | { kind: 'sticker'; id: string }
    | { kind: 'gif'; id: string };

function safeFileName(name: string): string {
    return name.replace(UNSAFE_NAME_GLOBAL, '').slice(0, 255) || 'file';
}

/** A shown message after its self-destruct deadline: nothing of the payload is kept. */
function expired(m: Message): Message {
    return { ...m, deletedAt: m.deletedAt ?? new Date().toISOString(), content: '', _payload: undefined };
}

// Channels carry public "p1:" text; direct chats and groups carry v4 ciphertext, opened by
// the Messenger (lib/v4/messenger.ts) one message at a time, in order, so ratchets stay in step.
export const useMessages = (
    conversationId:      number | undefined,
    currentUserId:       number | string | undefined,
    socket:              Socket | null,
    onDecryptedMessage?: (msg: Message) => void,
    conversationType?:   ConversationType,
    messenger?:          Messenger | null,
    /** Plan 5c background inbox: socket messages are decrypted there, in order, once. */
    inbox?:              Inbox | null,
) => {
    const [messages,       setMessages]       = useState<Message[]>([]);
    const [typingUsers,    setTypingUsers]    = useState<{ userId: number; nickname: string }[]>([]);
    const [hasMore,        setHasMore]        = useState(true);
    const [hasMoreNewer,   setHasMoreNewer]   = useState(false);
    const [isLoadingMore,  setIsLoadingMore]  = useState(false);
    const [isLoadingNewer, setIsLoadingNewer] = useState(false);
    const [jumpTarget,     setJumpTarget]     = useState<number | null>(null);
    const [firstUnreadId,  setFirstUnreadId]  = useState<number | null>(null);
    const [sendBlocked,    setSendBlocked]    = useState<'no_devices' | 'key_changed' | 'failed' | null>(null);
    /** QA S1: group members left out of new messages because their security key changed. */
    const [keyChangedMembers, setKeyChangedMembers] = useState<number[]>([]);
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [uploadError,    setUploadError]    = useState<string | null>(null);
    const uploadAbort = useRef<AbortController | null>(null);

    const messagesRef      = useRef<Message[]>([]);
    /** Codex QA #1: where the open chat's next reconnect resync starts (server time). */
    const resyncRef        = useRef<{ conversationId: number; changesSince: string } | null>(null);
    const hasMoreNewerRef  = useRef(false);
    const typingTimers     = useRef<Map<number, NodeJS.Timeout>>(new Map());
    const typingTimeout    = useRef<NodeJS.Timeout | null>(null);
    const lastTypingSentAt = useRef<number>(0);
    const TYPING_THROTTLE_MS = 1500;

    // Self-destruct (plan 5b §5): one timer per shown message with a deadline. The reader
    // hides the message itself; the server sweep deletes it, so no deleteMessage is sent.
    const expiryTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

    const isChannel = conversationType === 'CHANNEL';
    const conv: ConvRef | null = conversationId && (conversationType === 'DIRECT' || conversationType === 'GROUP')
        ? { id: conversationId, type: conversationType } : null;
    const convKey = conv ? `${conv.id}:${conv.type}` : '';

    useEffect(() => { messagesRef.current = messages; }, [messages]);
    useEffect(() => { hasMoreNewerRef.current = hasMoreNewer; }, [hasMoreNewer]);

    const forget = useCallback((m: Message) => {
        if (m._payload?.t === 'file') releaseAttachment(m._payload);
        if (m.id) void forgetPayload(Number(m.id)).catch(() => undefined);
    }, []);

    const expireNow = useCallback((id: number) => {
        expiryTimers.current.delete(id);
        setMessages(prev => prev.map(m => {
            if (m.id !== id || m.deletedAt) return m;
            forget(m);
            return expired(m);
        }));
    }, [forget]);

    /** Hides messages past their deadline and schedules the rest. */
    const withExpiry = useCallback((msgs: Message[]): Message[] => msgs.map(m => {
        if (!m.id || m.deletedAt) return m;
        const deadline = expiryDeadline(
            { createdAt: String(m.createdAt), scheduledAt: m.scheduledAt ?? null, expiresAt: m.expiresAt ?? null },
            m._payload?.ttl,
        );
        if (deadline === null) return m;
        const delay = deadline - Date.now();
        if (delay <= 0) { forget(m); return expired(m); }
        const id = Number(m.id);
        // Lets the cache drop this plaintext at the deadline even if this tab is gone by then.
        void markPayloadExpiry(id, deadline).catch(() => undefined);
        if (!expiryTimers.current.has(id) && delay <= MAX_TIMER_MS) {
            expiryTimers.current.set(id, setTimeout(() => expireNow(id), delay));
        }
        return m;
    }), [expireNow, forget]);

    useEffect(() => {
        const timers = expiryTimers.current;
        return () => {
            for (const tid of timers.values()) clearTimeout(tid);
            timers.clear();
        };
    }, [conversationId]);

    const flushHistorySoon = useCallback(() => {
        if (!messenger || !conv) return;
        const id = conv.id;
        void messenger.flushHistory(id);
        setTimeout(() => { void messenger.flushHistory(id); }, HISTORY_FLUSH_DELAY_MS);
    }, [messenger, convKey]); // eslint-disable-line react-hooks/exhaustive-deps

    /** Raw server messages → what the UI shows (sequential for v4). */
    const present = useCallback(async (raw: Message[], source: 'http' | 'socket' = 'http'): Promise<Message[]> => {
        if (!conv) return withExpiry(raw.map(m => toDisplayMessage(m, conversationType)));
        const out: Message[] = [];
        const textById = new Map<number, string>();
        for (const m of raw) {
            const sm = asServerMessage(m);
            let shown: Awaited<ReturnType<Messenger['show']>> | undefined;
            let state: DecryptState | undefined;
            if (source === 'socket' && inbox) {
                const e = await inbox.push(conv, sm);
                shown = e.shown;
                state = e.state;
            } else if (inbox) {
                // Under the chat's inbox lock: never in parallel with the inbox (review C2).
                const e = await inbox.open(conv, sm);
                shown = e.shown;
                state = e.state;
            } else if (messenger) {
                shown = await messenger.show(conv, sm, source);
            }
            const view = toDisplayMessage(m, conversationType, shown, state);
            if (m.id && shown?.ok && view.content) textById.set(Number(m.id), view.content);
            out.push(view);
        }
        const known = new Map(messagesRef.current.filter(m => m.id && m.content).map(m => [Number(m.id), m.content]));
        const withReplies: Message[] = [];
        for (const [i, m] of out.entries()) {
            const rawReply = raw[i].replyTo;
            if (!m.replyTo || !rawReply) { withReplies.push(m); continue; }
            const quoted = textById.get(m.replyTo.id) ?? known.get(m.replyTo.id)
                ?? await previewFor({ id: rawReply.id, content: rawReply.content ?? '', senderId: rawReply.sender?.id ?? 0 },
                    conversationType, conv.id, loadLatestPayload) ?? '';
            withReplies.push({ ...m, replyTo: { ...m.replyTo, content: quoted } });
        }
        flushHistorySoon();
        return withExpiry(withReplies);
    }, [messenger, inbox, convKey, conversationType, flushHistorySoon, withExpiry]); // eslint-disable-line react-hooks/exhaustive-deps

    // A message waiting for its key turns into the message when the inbox opens it (plan 5c).
    useEffect(() => {
        if (!inbox || !conversationId) return;
        return inbox.subscribe((e) => {
            if (e.conversationId !== conversationId) return;
            setMessages(prev => {
                const i = prev.findIndex(m => m.id === e.messageId && (m.editSeq ?? 0) === e.editSeq && m._undecryptable);
                if (i === -1) return prev;
                const next = [...prev];
                next[i] = toDisplayMessage(prev[i], conversationType, e.shown, e.state);
                return next;
            });
        });
    }, [inbox, conversationId, conversationType]);

    // Initial load
    useEffect(() => {
        if (!conversationId) {
            setMessages([]); setTypingUsers([]);
            setHasMore(true); setHasMoreNewer(false);
            setFirstUnreadId(null);
            return;
        }

        setMessages([]); setTypingUsers([]);
        setHasMoreNewer(false); setFirstUnreadId(null); setSendBlocked(null); setKeyChangedMembers([]);
        resyncRef.current = null;

        const ctrl = new AbortController();

        (async () => {
            try {
                // The inbox decrypts this chat's new messages in order first; then they are cached.
                if (inbox && conv) await inbox.waitFor(conv);
                const res = await api.get(`/conversations/${conversationId}/messages`, { signal: ctrl.signal });
                const rawData: Message[] = Array.isArray(res.data) ? res.data : res.data.messages;
                const meta    = Array.isArray(res.data) ? null : res.data.meta;

                const shown = await present(rawData);
                if (ctrl.signal.aborted) return;
                setMessages(shown);
                setHasMore(rawData.length >= 30);
                resyncRef.current = { conversationId, changesSince: resyncStart(rawData).changesSince };
                if (meta?.firstUnreadId) setFirstUnreadId(meta.firstUnreadId);

                if (socket) socket.emit('markAsRead', { conversationId });
                if (shown.length > 0) onDecryptedMessage?.(shown[shown.length - 1]);
            } catch (e: unknown) {
                if (getErrorName(e) !== 'CanceledError') console.error('useMessages fetch:', e);
            }
        })();

        return () => ctrl.abort();
    }, [conversationId, socket, messenger]); // eslint-disable-line react-hooks/exhaustive-deps

    // Codex QA #1: a reconnect does not reload the open chat, so fetch what it missed while the
    // socket was down (new messages, edits, scheduled deliveries, deletions) and merge it in.
    useEffect(() => {
        if (!socket || !conversationId) return;
        let busy = false;
        const onConnect = async () => {
            const from = resyncRef.current;
            if (busy || !from || from.conversationId !== conversationId) return;
            busy = true;
            const stale = () => resyncRef.current?.conversationId !== conversationId;
            try {
                // The inbox decrypts the missed messages in order first; they are then read from cache.
                if (inbox && conv) await inbox.waitFor(conv);
                const afterId = hasMoreNewerRef.current ? null : resyncStart(messagesRef.current).afterId;
                const r = await fetchChatResync(api, conversationId, { afterId, changesSince: from.changesSince });
                if (stale()) return;
                const added = await present(r.added);
                const changed = await present(r.changed);
                if (stale()) return;
                resyncRef.current = { conversationId, changesSince: r.changesSince };
                const expire = (m: Message) => { forget(m); return expired(m); };
                setMessages(prev => applyResync(
                    prev,
                    { added: r.added.map((raw, i) => ({ raw, shown: added[i] })), changed, deletedIds: r.deletedIds },
                    { me: currentUserId, since: from.changesSince, expire },
                ));
                if (added.length) {
                    onDecryptedMessage?.(added[added.length - 1]);
                    if (r.added.some(m => String(m.senderId) !== String(currentUserId))) {
                        socket.emit('markAsRead', { conversationId });
                    }
                }
            } catch (e: unknown) {
                console.error('useMessages resync:', e);
            } finally {
                busy = false;
            }
        };
        const handler = () => { void onConnect(); };
        socket.on('connect', handler);
        return () => { socket.off('connect', handler); };
    }, [socket, conversationId, present, forget, currentUserId, inbox, convKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const deduplicateMessages = (msgs: Message[]): Message[] => {
        const seen = new Set<number | string>();
        return msgs.filter(m => {
            const id = m.id ?? m._queueId;
            if (!id || seen.has(id)) return false;
            seen.add(id); return true;
        });
    };

    const loadMoreMessages = useCallback(async () => {
        if (!conversationId || isLoadingMore || !hasMore || !messagesRef.current.length) return;
        setIsLoadingMore(true);
        try {
            const cursor = messagesRef.current[0].id;
            const res    = await api.get(`/conversations/${conversationId}/messages?cursor=${cursor}`);
            const data   = Array.isArray(res.data) ? res.data : res.data.messages;
            if (data.length < 30) setHasMore(false);
            const shown = await present(data);
            setMessages(prev => deduplicateMessages([...shown, ...prev]));
        } catch (e) {
            console.error('loadMore:', e);
        } finally {
            setIsLoadingMore(false);
        }
    }, [conversationId, isLoadingMore, hasMore, present]);

    const loadNewerMessages = useCallback(async () => {
        if (!conversationId || isLoadingNewer || !hasMoreNewer || !messagesRef.current.length) return;
        setIsLoadingNewer(true);
        try {
            const lastId = messagesRef.current[messagesRef.current.length - 1].id;
            const res    = await api.get(`/conversations/${conversationId}/messages?after=${lastId}`);
            const data   = Array.isArray(res.data) ? res.data : res.data.messages;
            if (!data.length) { setHasMoreNewer(false); return; }
            if (data.length < 30) setHasMoreNewer(false);
            const shown = await present(data);
            setMessages(prev => deduplicateMessages([...prev, ...shown]));
        } catch (e) {
            console.error('loadNewer:', e);
        } finally {
            setIsLoadingNewer(false);
        }
    }, [conversationId, isLoadingNewer, hasMoreNewer, present]);

    const clearUnreadDivider = useCallback(() => {
        setFirstUnreadId(null);
    }, []);

    // Socket events
    useEffect(() => {
        if (!socket) return;

        const onMessage = async (msg: Message) => {
            if (msg.conversationId !== conversationId) return;

            const isOwnEcho = String(msg.senderId) === String(currentUserId);
            const [shown] = await present([msg], 'socket');

            onDecryptedMessage?.(shown);

            setMessages(prev => {
                if (shown.id && prev.some(m => m.id === shown.id)) return prev;
                if (isOwnEcho) {
                    const idx = prev.findIndex(
                        m => !m.id && String(m.senderId) === String(currentUserId) && m._pendingCipher === msg.content,
                    );
                    if (idx !== -1) {
                        const next = [...prev];
                        next[idx] = { ...shown, isPending: false, _queueId: undefined, _pendingCipher: undefined };
                        return next;
                    }
                }
                setHasMoreNewer(false);
                return [...prev, shown];
            });

            setTypingUsers(prev => prev.filter(t => t.userId !== Number(msg.senderId)));
            if (!isOwnEcho) socket.emit('markAsRead', { conversationId });
        };

        const onMessageScheduled = async (msg: Message) => {
            if (msg.conversationId !== conversationId) return;
            const own = reconcileScheduledMessage(messagesRef.current, msg, currentUserId);
            if (own.plaintext !== null) {
                setMessages(prev => reconcileScheduledMessage(prev, msg, currentUserId).messages);
                return;
            }
            const [shown] = await present([msg], 'socket');
            setMessages(prev => (prev.some(m => m.id === shown.id) ? prev : [...prev, shown]));
        };

        const onDeleted = (data: { messageId: number; conversationId: number }) => {
            if (data.conversationId !== conversationId) return;
            setMessages(prev => prev.map(m => {
                if (m.id !== data.messageId) return m;
                forget(m);
                return expired(m);
            }));
        };

        const onEdited = async (data: {
            messageId: number; content: string; editedAt: string; conversationId: number;
            editSeq?: number; envelopes?: Message['envelopes']; groupKeyMessage?: string | null; historyEnvelope?: string | null;
            senderDeviceId?: number | null;
        }) => {
            if (data.conversationId !== conversationId) return;
            const existing = messagesRef.current.find(m => m.id === data.messageId);
            if (!existing) return;
            const updated: Message = {
                ...existing, content: data.content, editedAt: data.editedAt, editSeq: data.editSeq ?? existing.editSeq,
                senderDeviceId: data.senderDeviceId ?? existing.senderDeviceId,
                envelopes: data.envelopes, groupKeyMessage: data.groupKeyMessage ?? null, historyEnvelope: data.historyEnvelope ?? null,
                replyTo: null,
            };
            const [shown] = await present([updated], 'socket');
            setMessages(prev => prev.map(m => m.id === data.messageId ? { ...shown, replyTo: m.replyTo } : m));
        };

        const onReaction = (data: { messageId: number; reactions: Reaction[]; conversationId: number }) => {
            if (data.conversationId !== conversationId) return;
            setMessages(prev => prev.map(m => m.id === data.messageId ? { ...m, reactions: data.reactions } : m));
        };

        const onRead = (data: { userId: number; conversationId: number }) => {
            if (data.conversationId !== conversationId) return;
            if (String(data.userId) !== String(currentUserId)) {
                setMessages(prev => prev.map(m => String(m.senderId) === String(currentUserId) ? { ...m, isRead: true } : m));
            }
        };

        const onTyping = (data: { userId: number; nickname: string; conversationId: number; isTyping: boolean }) => {
            if (data.conversationId !== conversationId) return;
            if (String(data.userId) === String(currentUserId)) return;
            if (data.isTyping) {
                setTypingUsers(prev => {
                    if (prev.some(t => t.userId === data.userId)) return prev;
                    return [...prev, { userId: data.userId, nickname: data.nickname }];
                });
                const existing = typingTimers.current.get(data.userId);
                if (existing) clearTimeout(existing);
                typingTimers.current.set(data.userId, setTimeout(() => {
                    setTypingUsers(prev => prev.filter(t => t.userId !== data.userId));
                    typingTimers.current.delete(data.userId);
                }, 3500));
            } else {
                const timer = typingTimers.current.get(data.userId);
                if (timer) { clearTimeout(timer); typingTimers.current.delete(data.userId); }
                setTypingUsers(prev => prev.filter(t => t.userId !== data.userId));
            }
        };

        socket.on('onMessage',          onMessage);
        socket.on('messageScheduled',   onMessageScheduled);
        socket.on('messageDeleted',     onDeleted);
        socket.on('messageEdited',      onEdited);
        socket.on('reactionToggled',    onReaction);
        socket.on('onTyping',           onTyping);
        socket.on('conversationRead',   onRead);

        return () => {
            socket.off('onMessage',         onMessage);
            socket.off('messageScheduled',  onMessageScheduled);
            socket.off('messageDeleted',    onDeleted);
            socket.off('messageEdited',     onEdited);
            socket.off('reactionToggled',   onReaction);
            socket.off('onTyping',          onTyping);
            socket.off('conversationRead',  onRead);
        };
    }, [socket, conversationId, currentUserId, present, forget]); // eslint-disable-line react-hooks/exhaustive-deps

    /** The sendMessage payload for `text` in this conversation; null when it cannot be sent. */
    /**
     * The sendMessage payload for `payload` in this conversation; null when it cannot be sent.
     * `ttl` and `fileUrl` also travel in clear: the server needs them for expiry and file access.
     */
    const buildSendPayload = useCallback(async (
        payload: V4Payload,
        opts: { replyToId?: number; scheduledAt?: Date | null; fileUrl?: string } = {},
    ) => {
        if (!conversationId) return null;
        const scheduledAt = opts.scheduledAt ? opts.scheduledAt.toISOString() : undefined;
        const clear = { fileUrl: opts.fileUrl, ttl: payload.ttl };
        if (isChannel) {
            const content = payload.t === 'text' ? encodeChannelText(payload.body) : encodeChannelPayload(payload);
            return { conversationId, content, clientMsgId: newClientMsgId(), replyToId: opts.replyToId, scheduledAt, ...clear };
        }
        if (!conv || !messenger) return null;
        try {
            const sealed = await messenger.prepareSend(conv, payload, { replyToId: opts.replyToId, scheduledAt });
            if (conv.type === 'GROUP') setKeyChangedMembers(messenger.keyChangedUsers?.(conv.id) ?? []);
            return { ...sealed, ...clear };
        } catch (e) {
            setSendBlocked(e instanceof NoRecipientDevices ? 'no_devices' : e instanceof UserIdentityChangedError ? 'key_changed' : 'failed');
            return null;
        }
    }, [conversationId, isChannel, messenger, convKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const buildSend = useCallback((text: string, replyToId?: number, scheduledAt?: Date | null, ttl?: Ttl) =>
        buildSendPayload({ v: 1, t: 'text', body: text, ...(ttl ? { ttl } : {}) }, { replyToId, scheduledAt }),
    [buildSendPayload]);

    // Offline queue: encrypted at flush time
    const flushMessage = useCallback(async (msg: QueuedMessage): Promise<boolean> => {
        if (!socket?.connected) return false;
        const payload = await buildSend(msg.content, msg.replyToId, null, msg.ttl).catch(() => null);
        if (!payload) return false;
        socket.emit('sendMessage', payload);
        return true;
    }, [socket, buildSend]);

    const { queue: offlineQueue, isOnline, enqueue, flush } = useOfflineQueue(
        flushMessage,
        (failedMsg) => {
            setMessages(prev => prev.map(m =>
                m._queueId === failedMsg.queueId
                    ? { ...m, isPending: false, _sendFailed: true }
                    : m
            ));
        }
    );

    useEffect(() => {
        if (!socket) return;
        const onConnect = () => flush();
        socket.on('connect', onConnect);
        return () => { socket.off('connect', onConnect); };
    }, [socket, flush]);

    const sendMessage = useCallback(async (
        content: string,
        replyToId?: number,
        scheduledAt?: Date | null,
        ttl?: Ttl,
    ): Promise<boolean> => {
        // true once the message is sent or queued; false leaves the text with the caller.
        if (!content.trim() || !conversationId || !currentUserId) return false;
        if (!isChannel && !conv) return false;

        const canSend = !!socket?.connected && isOnline;

        if (!canSend && !scheduledAt) {
            const queueId = enqueue({ conversationId, content, replyToId, ttl, createdAt: new Date().toISOString(), senderId: currentUserId });
            setMessages(prev => [...prev, {
                content, senderId: currentUserId, conversationId,
                createdAt: new Date().toISOString(), deletedAt: null, editedAt: null,
                reactions: [], replyToId: replyToId ?? null, isRead: false,
                isPending: true, _queueId: queueId,
            }]);
            return true;
        }
        if (!socket) return false;

        const payload = await buildSend(content, replyToId, scheduledAt, ttl);
        if (!payload) return false;
        setSendBlocked(null);

        setMessages(prev => [...prev, {
            content, senderId: currentUserId, conversationId,
            createdAt: new Date().toISOString(), deletedAt: null, editedAt: null,
            reactions: [], replyToId: replyToId ?? null, isRead: false,
            scheduledAt: scheduledAt ? scheduledAt.toISOString() : null,
            _queueId: `tmp-${payload.clientMsgId}`,
            _pendingCipher: payload.content,
            _payload: { v: 1, t: 'text', body: content, ...(ttl ? { ttl } : {}) },
        }]);

        socket.emit('sendMessage', payload);
        socket.emit('typing', { conversationId, isTyping: false });
        return true;
    }, [conversationId, currentUserId, socket, isOnline, enqueue, isChannel, buildSend, convKey]); // eslint-disable-line react-hooks/exhaustive-deps

    /** Encrypts and uploads a file or voice message; returns its payload and fileUrl. */
    const uploadPayload = useCallback(async (
        input: Extract<AttachmentInput, { kind: 'file' | 'voice' }>, signal: AbortSignal,
    ): Promise<{ payload: FilePayload; fileUrl: string; localUrl: string }> => {
        let data: Blob;
        let name: string;
        let mime: string;
        let meta: FilePayload['meta'];
        if (input.kind === 'voice') {
            data = input.blob;
            mime = baseMime(input.mime, 'audio/webm');
            name = voiceFileName(input.mime);
            meta = voiceMeta(input.duration, input.waveform);
        } else {
            let file = input.file;
            mime = baseMime(file.type || mimeFromFileName(file.name) || '');
            if (mime.startsWith('image/')) {
                const c = await compressImage(file, { maxWidth: 1920, maxHeight: 1920, quality: 0.75, outputFormat: 'image/jpeg', skipIfSmaller: 100 * 1024 });
                if (c.wasCompressed) { file = c.file; mime = baseMime(c.file.type, mime); }
                meta = await imageMeta(file);
            }
            data = file;
            name = safeFileName(input.file.name);
        }
        const { blob, key } = await encryptAttachment(data);
        const { fileUrl, path } = await uploadAttachment(blob, setUploadProgress, signal);
        const payload: FilePayload = { v: 1, t: 'file', path, name, mime, size: data.size, key };
        if (meta && Object.keys(meta).length) payload.meta = meta;
        return { payload, fileUrl, localUrl: URL.createObjectURL(data) };
    }, []);

    /** Files, voice, stickers and GIFs. Needs a live connection (attachments are not queued). */
    const sendAttachment = useCallback(async (
        input: AttachmentInput, opts: { replyToId?: number; ttl?: Ttl } = {},
    ): Promise<boolean> => {
        if (!conversationId || !currentUserId || !socket?.connected || !isOnline) return false;
        if (!isChannel && !conv) return false;
        setUploadError(null);

        let payload: FilePayload | StickerPayload | GifPayload;
        let fileUrl: string | undefined;
        let localUrl: string | undefined;
        if (input.kind === 'sticker' || input.kind === 'gif') {
            payload = { v: 1, t: input.kind, id: input.id };
        } else {
            const ctrl = new AbortController();
            uploadAbort.current = ctrl;
            setUploadProgress(0);
            try {
                ({ payload, fileUrl, localUrl } = await uploadPayload(input, ctrl.signal));
            } catch (e) {
                const msg = e instanceof Error ? e.message : 'Upload failed';
                setUploadError(msg === 'Upload cancelled' ? null : msg);
                return false;
            } finally {
                setUploadProgress(null);
                uploadAbort.current = null;
            }
        }
        if (opts.ttl) payload = { ...payload, ttl: opts.ttl };

        const sendPayload = await buildSendPayload(payload, { replyToId: opts.replyToId, fileUrl });
        if (!sendPayload) {
            if (localUrl) URL.revokeObjectURL(localUrl);
            return false;
        }
        setSendBlocked(null);
        setMessages(prev => [...prev, {
            content: '', senderId: currentUserId, conversationId,
            createdAt: new Date().toISOString(), deletedAt: null, editedAt: null,
            reactions: [], replyToId: opts.replyToId ?? null, isRead: false,
            fileUrl: fileUrl ?? null, _localBlobUrl: localUrl, _payload: payload,
            _queueId: `tmp-${sendPayload.clientMsgId}`, _pendingCipher: sendPayload.content,
        }]);
        socket.emit('sendMessage', sendPayload);
        return true;
    }, [conversationId, currentUserId, socket, isOnline, isChannel, buildSendPayload, uploadPayload, convKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const cancelUpload = useCallback(() => { uploadAbort.current?.abort(); }, []);
    const clearUploadError = useCallback(() => setUploadError(null), []);

    const deleteMessage  = useCallback((messageId: number) => { socket?.emit('deleteMessage', { messageId }); }, [socket]);

    const editMessage    = useCallback(async (messageId: number, content: string) => {
        if (!socket) return;
        const msg = messagesRef.current.find(m => m.id === messageId);
        if (!msg) return;
        let payload: Record<string, unknown>;
        if (isChannel) {
            try {
                payload = { messageId, content: encodeChannelText(content), editSeq: (msg.editSeq ?? 0) + 1 };
            } catch {
                return;
            }
        } else {
            if (!conv || !messenger) return;
            try {
                const ttl = msg._payload?.ttl;
                payload = await messenger.prepareEdit(conv, asServerMessage(msg), { v: 1, t: 'text', body: content, ...(ttl ? { ttl } : {}) });
            } catch (e) {
                console.error('[editMessage] encrypt failed:', e);
                return;
            }
        }
        socket.emit('editMessage', payload);
        setMessages(prev => prev.map(m => m.id === messageId
            ? {
                ...m, content, editedAt: new Date().toISOString(), editSeq: (m.editSeq ?? 0) + 1,
                _payload: { v: 1, t: 'text', body: content, ...(m._payload?.ttl ? { ttl: m._payload.ttl } : {}) },
            }
            : m));
    }, [socket, isChannel, messenger, convKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const toggleReaction = useCallback((messageId: number, emoji: string) => { socket?.emit('toggleReaction', { messageId, emoji }); }, [socket]);

    const notifyTyping   = useCallback(() => {
        if (!socket || !conversationId) return;
        const now = Date.now();
        if (now - lastTypingSentAt.current < TYPING_THROTTLE_MS) return;
        lastTypingSentAt.current = now;
        socket.emit('typing', { conversationId, isTyping: true });
        if (typingTimeout.current) clearTimeout(typingTimeout.current);
        typingTimeout.current = setTimeout(() => {
            socket.emit('typing', { conversationId, isTyping: false });
            lastTypingSentAt.current = 0;
        }, 2500);
    }, [socket, conversationId]);

    const jumpToMessage = useCallback(async (messageId: number) => {
        if (messagesRef.current.some(m => m.id === messageId)) { setJumpTarget(messageId); return; }
        try {
            const res   = await api.get(`/conversations/${conversationId}/messages?around=${messageId}`);
            const data  = Array.isArray(res.data) ? res.data : res.data.messages;
            setMessages(await present(data));
            setHasMore(true); setHasMoreNewer(true); setJumpTarget(messageId);
        } catch (e) { console.error('jumpToMessage:', e); }
    }, [conversationId, present]);

    const resetToLatest = useCallback(async () => {
        if (!conversationId) return;
        try {
            const res  = await api.get(`/conversations/${conversationId}/messages`);
            const data = Array.isArray(res.data) ? res.data : res.data.messages;
            setMessages(await present(data));
            setHasMore(data.length >= 30); setHasMoreNewer(false);
            if (socket) socket.emit('markAsRead', { conversationId });
        } catch (e) { console.error('resetToLatest:', e); }
    }, [conversationId, socket, present]);

    const clearJumpTarget = useCallback(() => setJumpTarget(null), []);

    return {
        messages, typingUsers,
        hasMore, hasMoreNewer,
        isLoadingMore, isLoadingNewer,
        jumpTarget, firstUnreadId, clearUnreadDivider,
        sendMessage, deleteMessage, editMessage,
        toggleReaction, notifyTyping,
        loadMoreMessages, loadNewerMessages, resetToLatest,
        jumpToMessage, clearJumpTarget,
        isOnline, offlineQueueCount: offlineQueue.length,
        sendBlocked,
        keyChangedMembers,
        sendAttachment, uploadProgress, uploadError, cancelUpload, clearUploadError,
        presentMessages: present,
    };
};
