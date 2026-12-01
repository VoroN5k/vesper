'use client';

import React, {
    useState, useRef, useEffect, UIEvent, useCallback,
} from 'react';
import { ArrowDown, Lock, Globe } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useMessages }              from '@/src/hooks/useMessages';
import { inboxFor, useMessaging } from '@/src/hooks/useMessaging';
import { useSearch }                from '@/src/hooks/useSearch';
import { useForward }               from '@/src/hooks/useForward';
import { messagePreview }           from '@/src/lib/v4/messageView';
import type { Ttl }                 from '@/src/lib/v4/payload';
import api                          from '@/src/lib/axios';

import { ChatHeader }        from './ChatHeader';
import { SearchPanel }       from './SearchPanel';
import { ChatInput }         from './ChatInput';
import { MessageItem }       from './message/MessageItem';
import { MediaPanel }        from './MediaPanel';
import { ForwardModal }      from './ForwardModal';

import { Conversation, Message } from '@/src/types/conversation.types';
import { User }                  from '@/src/types/auth.types';
import { Socket }                from 'socket.io-client';
import { isWithinEditWindow } from '@/src/lib/chatFormatters';
import {UserProfilePanel} from "@/src/components/chat/UserProfilePanel";

interface ChatAreaProps {
    currentUser:           User | null;
    conversation:          Conversation | null;
    conversations:         Conversation[];
    socket:                Socket | null;
    onConversationUpdate?: (updated: Partial<Conversation> & { id: number }) => void;
    onMarkRead?:           (conversationId: number) => void;
    onStartCall?:          (convId: number, targetUserId: number, type: 'audio' | 'video') => void;
    onBack?:                 () => void;
    onRemoveFriend?: (friendId: number) => void;
}

export default function ChatArea({
    currentUser, conversation, conversations, socket,
    onConversationUpdate, onMarkRead, onStartCall,
    onBack,
    onRemoveFriend,
}: Readonly<ChatAreaProps>) {
    const currentUserId = currentUser?.id;

    const [inputValue,     setInputValue]     = useState('');
    const [hoveredKey,     setHoveredKey]     = useState<string | null>(null);
    const [confirmDelId,   setConfirmDelId]   = useState<number | null>(null);
    const [editingId,      setEditingId]      = useState<number | null>(null);
    const [editingContent, setEditingContent] = useState('');
    const [pickerKey,      setPickerKey]      = useState<string | null>(null);
    const [replyTo,        setReplyTo]        = useState<Message | null>(null);
    const [searchNavIdx,   setSearchNavIdx]   = useState(0);
    const [showProfile, setShowProfile] = useState(false);
    const [showMedia,      setShowMedia]      = useState(false);
    const [showVoice,      setShowVoice]      = useState(false);
    const [forwardMsg,     setForwardMsg]     = useState<Message | null>(null);
    const [forwardNote,    setForwardNote]    = useState<string | null>(null);
    const tChat = useTranslations('chat');

    const fileInputRef   = useRef<HTMLInputElement>(null);
    const inputRef       = useRef<HTMLTextAreaElement>(null);
    const editInputRef   = useRef<HTMLInputElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const scrollRef      = useRef<HTMLDivElement>(null);
    const lastMsgIdRef   = useRef<string | number | null>(null);
    const msgRefsMap     = useRef<Record<number, HTMLDivElement | null>>({});
    const registerMsgRef = useCallback((messageId: number, el: HTMLDivElement | null) => {
        msgRefsMap.current[messageId] = el;
    }, []);

    const otherUserId = conversation?.type === 'DIRECT'
        ? conversation.members.find(m => m.userId !== currentUserId)?.userId
        : undefined;

    const myMember  = conversation?.members.find(m => m.userId === currentUserId);
    const peer = conversation?.type === 'DIRECT'
        ? (conversation.members.find(m => m.userId !== currentUserId)?.user ?? null)
        : null;
    const canPost   = conversation?.type !== 'CHANNEL' || myMember?.role !== 'MEMBER';
    const isGroup   = conversation?.type === 'GROUP';
    const isChannel = conversation?.type === 'CHANNEL';
    const canPin    = myMember?.role === 'OWNER' || myMember?.role === 'ADMIN';

    const messenger = useMessaging();

    const {
        messages, typingUsers,
        hasMore, hasMoreNewer,
        isLoadingMore, isLoadingNewer,
        jumpTarget, firstUnreadId, clearUnreadDivider,
        sendMessage, deleteMessage, editMessage, toggleReaction,
        notifyTyping, loadMoreMessages, loadNewerMessages, resetToLatest,
        jumpToMessage, clearJumpTarget,
        isOnline, offlineQueueCount, sendBlocked, keyChangedMembers,
        presentMessages,
        sendAttachment, uploadProgress, uploadError, cancelUpload, clearUploadError,
    } = useMessages(
        conversation?.id, currentUserId, socket,
        (msg) => {
            if (!msg.id) return;
            onConversationUpdate?.({
                id: msg.conversationId,
                lastMessage: {
                    id:        msg.id,
                    content:   messagePreview(msg),
                    senderId:  Number(msg.senderId),
                    createdAt: msg.createdAt as string,
                    fileUrl:   msg.fileUrl  ?? null,
                },
            });
        },
        conversation?.type,
        messenger,
        inboxFor(messenger)?.inbox ?? null,
    );

    const {
        query, setQuery, results, isSearching,
        isOpen: isSearchOpen, setIsOpen: setSearchOpen,
        close: closeSearch, loadedCount,
    } = useSearch(conversation?.id, conversation?.type);

    useEffect(() => {
        if (!messages.length) return;
        const last = messages[messages.length - 1];
        const id = last.id ?? (last.createdAt as string);
        if (id !== lastMsgIdRef.current && !jumpTarget && !hasMoreNewer) {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            lastMsgIdRef.current = id;
        }
    }, [messages]);

    useEffect(() => {
        if (!messages.length || !conversation) return;
        const last = messages[messages.length - 1];
        if (String(last.senderId) !== String(currentUserId)) onMarkRead?.(conversation.id);
    }, [messages]);

    useEffect(() => {
        if (jumpTarget === null) return;
        const el = msgRefsMap.current[jumpTarget];
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const t = setTimeout(clearJumpTarget, 2500);
            return () => clearTimeout(t);
        }
    }, [jumpTarget, messages]);

    // New search results start navigation from the first hit
    // (adjusting state during render instead of an effect avoids a stale frame).
    const [navResults, setNavResults] = useState(results);
    if (navResults !== results) {
        setNavResults(results);
        setSearchNavIdx(0);
    }

    useEffect(() => {
        if (editingId !== null) {
            editInputRef.current?.focus();
            const len = editInputRef.current?.value.length ?? 0;
            editInputRef.current?.setSelectionRange(len, len);
        }
    }, [editingId]);

    useEffect(() => {
        if (isSearchOpen) setTimeout(() => searchInputRef.current?.focus(), 50);
    }, [isSearchOpen]);

    useEffect(() => {
        if (replyTo) inputRef.current?.focus();
    }, [replyTo]);

    const handleScroll = async (e: UIEvent<HTMLDivElement>) => {
        const el = e.currentTarget;
        if (el.scrollTop <= 1 && hasMore && !isLoadingMore) {
            const prevHeight = el.scrollHeight;
            await loadMoreMessages();
            requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - prevHeight; });
            return;
        }
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (distanceFromBottom <= 100 && hasMoreNewer && !isLoadingNewer) {
            await loadNewerMessages();
        }

        if (distanceFromBottom < 100 && firstUnreadId) {
            clearUnreadDivider();
        }
    };

    const pinMessage = useCallback((msgId: number) => {
        if (!conversation) return;
        socket?.emit('pinMessage', { conversationId: conversation.id, messageId: msgId });
    }, [socket, conversation]);

    const handleToggleSearch = useCallback(() => {
        setSearchOpen(o => !o);
    }, []);

    const handleToggleMedia = useCallback(() => {
        setShowMedia(o => !o);
    }, []);

    const handleChatCleared = useCallback(() => {
        resetToLatest();
    }, [resetToLatest]);

    const startEdit = (msg: Message) => {
        if (!msg.id || msg.deletedAt || msg.fileUrl) return;
        if (!isWithinEditWindow(msg.createdAt)) return;
        setEditingId(msg.id); setEditingContent(msg.content);
        setConfirmDelId(null); setPickerKey(null);
    };
    const cancelEdit = () => { setEditingId(null); setEditingContent(''); };
    const submitEdit = (id: number) => {
        if (editingContent.trim()) editMessage(id, editingContent.trim());
        cancelEdit();
    };

    // Declared after the handlers it calls (cancelEdit, handleCancelImagePreview).
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (editingId !== null) cancelEdit();
            else if (replyTo)       setReplyTo(null);
            else if (isSearchOpen)  closeSearch();
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [editingId, replyTo, isSearchOpen]);

    const navSearch = (dir: 'prev' | 'next') => {
        if (!results.length) return;
        const next = dir === 'next'
            ? (searchNavIdx + 1) % results.length
            : (searchNavIdx - 1 + results.length) % results.length;
        setSearchNavIdx(next);
        const msg = results[next];
        if (msg.id) jumpToMessage(msg.id);
    };

    const { forward } = useForward(messenger, socket);

    const handleForward = useCallback(async (targetId: number) => {
        const target = conversations.find(c => c.id === targetId);
        if (!forwardMsg || !target) return;
        const ok = await forward(forwardMsg, target);
        setForwardMsg(null);
        setForwardNote(ok ? tChat('forwarded') : tChat('forward_failed'));
        setTimeout(() => setForwardNote(null), 2500);
    }, [forwardMsg, conversations, forward, tChat]);

    const attach = useCallback((input: Parameters<typeof sendAttachment>[0], ttl?: Ttl) => {
        void sendAttachment(input, { replyToId: replyTo?.id, ttl }).then(ok => { if (ok) setReplyTo(null); });
    }, [sendAttachment, replyTo]);

    // ── Main submit: send the text ──
    const handleSubmit = useCallback(async (
        e: React.FormEvent,
        scheduledAt?: Date | null,
        ttl?: Ttl | null,
    ) => {
        e.preventDefault();

        if (inputValue.trim().length > 0) {
            const plaintext = inputValue.trim();
            // Keep the text (and the sidebar as it was) when the send could not be prepared.
            if (!await sendMessage(plaintext, replyTo?.id, scheduledAt, ttl ?? undefined)) return;
            // Update the sidebar preview immediately with plaintext so it never shows
            // ciphertext while waiting for the server echo to arrive.
            if (conversation && onConversationUpdate) {
                onConversationUpdate({
                    id:         conversation.id,
                    updatedAt:  new Date().toISOString(),
                    lastMessage: {
                        id:        Date.now(),
                        content:   plaintext,
                        senderId:  currentUser?.id ?? 0,
                        createdAt: new Date().toISOString(),
                        fileUrl:   null,
                    },
                });
            }
            setInputValue('');
            setReplyTo(null);
        }
    }, [inputValue, replyTo, sendMessage, conversation]);

    // ── Empty state ──────────────────────────────────────────────────────────────
    if (!conversation) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center">
                <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
                     style={{ background: 'var(--accent-dim)', border: '1px solid var(--border-accent)', boxShadow: '0 0 32px var(--accent-glow)' }}>
                    <Lock size={24} style={{ color: 'var(--accent-bright)' }} />
                </div>
                <p className="text-[15px] font-medium mb-2" style={{ color: 'var(--text-1)' }}>End-to-end encrypted</p>
                <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>Select a conversation to begin</p>
            </div>
        );
    }

    return (
        <main
            className="flex-1 flex flex-col relative min-w-0 overflow-x-hidden"
        >
            {/* ── Jump to latest ── */}
            {hasMoreNewer && (
                <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-20">
                    <button onClick={resetToLatest}
                            className="flex items-center gap-2 px-4 py-2 rounded-full text-[12px] font-semibold text-white cursor-pointer transition-all duration-150 active:scale-95"
                            style={{ background: 'var(--accent)', boxShadow: '0 4px 16px rgba(124,77,255,0.4)' }}>
                        <ArrowDown size={13} />
                        Jump to latest
                    </button>
                </div>
            )}

            {/* ── Header ── */}
            <ChatHeader
                conversation={conversation}
                currentUser={currentUser}
                isSearchOpen={isSearchOpen}
                showMedia={showMedia}
                onToggleSearch={() => setSearchOpen(o => !o)}
                onToggleMedia={() => setShowMedia(o => !o)}
                onStartCall={onStartCall}
                onJumpToMessage={jumpToMessage}
                onBack={onBack}
                onOpenProfile={() => setShowProfile(true)}
            />

            {/* Pinned messages are shown in ChatHeader (multi-pin banner) */}

            {isChannel && (
                <div className="flex items-center justify-center gap-1.5 px-4 py-1.5 text-[11px]"
                     style={{ color: 'var(--text-3)', borderBottom: '1px solid var(--border)' }}>
                    <Globe size={11} />
                    {tChat('publicChannelBadge')}
                </div>
            )}

            {/* ── Search panel ── */}
            {isSearchOpen && (
                <SearchPanel
                    query={query} setQuery={setQuery} results={results}
                    isSearching={isSearching} loadedCount={loadedCount}
                    navIdx={searchNavIdx} currentUserId={currentUserId}
                    searchInputRef={searchInputRef}
                    onNavSearch={navSearch} onClose={closeSearch}
                    onJumpTo={(msgId, idx) => { setSearchNavIdx(idx); jumpToMessage(msgId); }}
                />
            )}

            {/* ── Messages ── */}
            <div ref={scrollRef} onScroll={handleScroll}
                 className="flex-1 overflow-y-auto overflow-x-hidden py-4 chat-scroll"
                 style={{ paddingBottom: '8px' }}>
                {isLoadingMore && (
                    <div className="flex justify-center py-3">
                        <div className="w-4 h-4 rounded-full border-2 border-t-transparent"
                             style={{ borderColor: 'var(--border-md)', borderTopColor: 'var(--accent)', animation: 'spinSlow 0.8s linear infinite' }} />
                    </div>
                )}

                {messages.map((msg: Message, idx: number) => (
                    <MessageItem
                        key={msg.id ? `msg-${msg.id}` : `tmp-${idx}`}
                        msg={msg}
                        onForwardMsg={setForwardMsg}
                        prevMsg={idx > 0 ? messages[idx - 1] : null}
                        currentUserId={currentUserId}
                        isGroup={!!isGroup}
                        isChannel={!!isChannel}
                        canPin={!!canPin}
                        isSearchOpen={isSearchOpen}
                        searchQuery={query}
                        jumpTarget={jumpTarget}
                        firstUnreadId={firstUnreadId}
                        hoveredKey={hoveredKey}
                        editingId={editingId}
                        editingContent={editingContent}
                        confirmDelId={confirmDelId}
                        pickerKey={pickerKey}
                        msgRefsMap={msgRefsMap}
                        onRegisterRef={registerMsgRef}
                        editInputRef={editInputRef}
                        onHover={setHoveredKey}
                        onSetReplyTo={setReplyTo}
                        onPinMessage={pinMessage}
                        onPickerKey={setPickerKey}
                        onToggleReaction={toggleReaction}
                        onConfirmDelete={setConfirmDelId}
                        onStartEdit={startEdit}
                        onSubmitEdit={submitEdit}
                        onCancelEdit={cancelEdit}
                        onEditContent={setEditingContent}
                        onDeleteMessage={deleteMessage}
                    />
                ))}

                {isLoadingNewer && (
                    <div className="flex justify-center py-3">
                        <div className="w-4 h-4 rounded-full border-2 border-t-transparent"
                             style={{ borderColor: 'var(--border-md)', borderTopColor: 'var(--accent)', animation: 'spinSlow 0.8s linear infinite' }} />
                    </div>
                )}

                <div ref={messagesEndRef} />
            </div>

            {/* QA S1: members left out of new group messages because their security key changed */}
            {isGroup && keyChangedMembers.length > 0 && (
                <div role="status" className="mx-4 mb-2 rounded-lg border border-amber-300/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                    {tChat('member_key_changed', {
                        names: keyChangedMembers
                            .map((id) => conversation.members.find((m) => m.userId === id)?.user.nickname ?? `#${id}`)
                            .join(', '),
                    })}
                </div>
            )}

            {/* ── Input ── */}
            <ChatInput
                key={conversation.id} // composer state (self-destruct timer, schedule) is per chat
                canPost={canPost}
                notice={sendBlocked === 'no_devices' ? tChat('peer_no_devices')
                    : sendBlocked === 'key_changed' ? tChat('peer_key_changed', { name: peer?.nickname ?? '' }) : null}
                sendError={sendBlocked === 'failed' ? tChat('send_failed') : null}
                inputValue={inputValue}
                replyTo={replyTo}
                typingUsers={typingUsers}
                isOnline={isOnline}
                socketConnected={!!socket?.connected}
                offlineQueueCount={offlineQueueCount}
                inputRef={inputRef}
                onInputChange={setInputValue}
                onSubmit={handleSubmit}
                onSetReplyTo={setReplyTo}
                notifyTyping={notifyTyping}
                richContent
                fileInputRef={fileInputRef}
                showVoice={showVoice}
                onSetShowVoice={setShowVoice}
                uploadProgress={uploadProgress}
                uploadError={uploadError ? tChat('upload_failed') : null}
                onCancelUpload={cancelUpload}
                onClearError={clearUploadError}
                onFileSelect={(file, ttl) => attach({ kind: 'file', file }, ttl)}
                onSendVoice={async (blob, waveform, duration, mime, ttl) => {
                    setShowVoice(false);
                    attach({ kind: 'voice', blob, mime, duration, waveform }, ttl);
                }}
                onSendGif={(id, ttl) => attach({ kind: 'gif', id }, ttl)}
                onSendSticker={(sticker, ttl) => attach({ kind: 'sticker', id: sticker.id }, ttl)}
            />

            {forwardNote && (
                <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full text-[12px]"
                     role="status" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-2)' }}>
                    {forwardNote}
                </div>
            )}

            {forwardMsg && (
                <ForwardModal
                    conversations={conversations}
                    currentUserId={currentUserId}
                    onForward={id => { void handleForward(id); }}
                    onClose={() => setForwardMsg(null)}
                    needsConfirm={target => target.type === 'CHANNEL' && conversation?.type !== 'CHANNEL'}
                />
            )}

            {showMedia && conversation && (
                <MediaPanel
                    conversationId={conversation.id}
                    currentUserId={currentUserId!}
                    onClose={() => setShowMedia(false)}
                    loadMedia={async () => {
                        const res = await api.get<Message[]>(`/conversations/${conversation.id}/media`);
                        return presentMessages(Array.isArray(res.data) ? res.data : []);
                    }}
                />
            )}

            {showProfile && conversation && (
                <UserProfilePanel
                    conversation={conversation}
                    currentUser={currentUser}
                    peer={peer}
                    onClose={() => setShowProfile(false)}
                    onStartCall={onStartCall}
                    onToggleSearch={handleToggleSearch}
                    onToggleMedia={handleToggleMedia}
                    onChatCleared={handleChatCleared}
                    onRemoveFriend={onRemoveFriend}
                />
            )}
        </main>
    );
}