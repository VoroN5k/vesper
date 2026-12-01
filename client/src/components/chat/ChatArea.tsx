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
import { MessageMenu }       from './message/MessageMenu';
import { ConfirmDialog }     from '@/src/components/ui/ConfirmDialog';
import { SelectionBar }      from './SelectionBar';
import { useMessageSelection } from '@/src/hooks/useMessageSelection';
import { deleteMessages }    from '@/src/lib/chat/batchDelete';
import { entryAnimation, markStarPlayed, messageKey, starPlayed } from '@/src/lib/chat/sendAnimation';
import { escapeTarget } from '@/src/lib/chat/escape';
import { singleFlight } from '@/src/lib/singleFlight';
import { menuStillValid, messageActions, selectionSummary, type ActionContext, type MessageAction } from '@/src/lib/chat/messageActions';
import type { PressPoint }    from '@/src/hooks/useLongPress';
import { useToast }          from '@/src/components/ui/Toast';
import { MediaPanel }        from './MediaPanel';
import { ForwardModal }      from './ForwardModal';

import { Conversation, Message } from '@/src/types/conversation.types';
import { User }                  from '@/src/types/auth.types';
import { Socket }                from 'socket.io-client';
import { isWithinEditWindow } from '@/src/lib/chatFormatters';
import { finishEdit, getDraft, setDraft, startEdit as beginEdit, type EditState } from '@/src/lib/chat/drafts';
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
    /** Unread messages in the other chats, for the back button. */
    unreadOthers?: number;
}

export default function ChatArea({
    currentUser, conversation, conversations, socket,
    onConversationUpdate, onMarkRead, onStartCall,
    onBack,
    onRemoveFriend,
    unreadOthers = 0,
}: Readonly<ChatAreaProps>) {
    const currentUserId = currentUser?.id;

    const [inputValue,     setInputValue]     = useState(() => (conversation ? getDraft(conversation.id) : ''));
    const [edit,           setEdit]           = useState<EditState | null>(null);
    // The message menu (long-press / right-click / 🙂) and the delete confirmation it can open.
    const [menu,           setMenu]           = useState<{ msg: Message; at: PressPoint } | null>(null);
    const [confirmDel,     setConfirmDel]     = useState<Message[] | null>(null);
    const [replyTo,        setReplyTo]        = useState<Message | null>(null);
    const [searchNavIdx,   setSearchNavIdx]   = useState(0);
    const [showProfile, setShowProfile] = useState(false);
    const [showMedia,      setShowMedia]      = useState(false);
    const [showVoice,      setShowVoice]      = useState(false);
    const [forwardMsgs,    setForwardMsgs]    = useState<Message[] | null>(null);
    // A forward or delete of several messages is running (one by one): the selection bar waits.
    const [busy,           setBusy]           = useState(false);
    const tChat = useTranslations('chat');
    const tMsg = useTranslations('message');
    const tSel = useTranslations('select');
    const toast = useToast();

    const fileInputRef   = useRef<HTMLInputElement>(null);
    const inputRef       = useRef<HTMLTextAreaElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const scrollRef      = useRef<HTMLDivElement>(null);
    const lastMsgIdRef   = useRef<string | number | null>(null);
    const msgRefsMap     = useRef<Record<number, HTMLDivElement | null>>({});
    const openMenu = useCallback((msg: Message, at: PressPoint) => setMenu({ msg, at }), []);
    const closeMenu = useCallback(() => setMenu(null), []);
    const registerMsgRef = useCallback((messageId: number, el: HTMLDivElement | null) => {
        msgRefsMap.current[messageId] = el;
    }, []);

    // Each chat keeps its own unsent text (lib/chat/drafts); a reply or edit belongs to the chat it started in.
    const [draftConvId, setDraftConvId] = useState(conversation?.id);
    if (conversation?.id !== draftConvId) {
        setDraftConvId(conversation?.id);
        setInputValue(conversation ? getDraft(conversation.id) : '');
        setEdit(null);
        setReplyTo(null);
    }
    const changeInput = useCallback((v: string) => {
        setInputValue(v);
        if (!edit && conversation) setDraft(conversation.id, v);
    }, [edit, conversation]);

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

    const messenger = useMessaging();

    const {
        messages, typingUsers,
        hasMore, hasMoreNewer,
        isLoadingMore, isLoadingNewer,
        jumpTarget, firstUnreadId, clearUnreadDivider,
        sendMessage, editMessage, toggleReaction,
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

    // A message changed under an open menu (deleted, edited or gone on another device) closes it.
    if (menu && !menuStillValid(menu.msg, messages.find(m => m.id === menu.msg.id))) setMenu(null);

    // Multi-select ("Вибрати", spec §5.3): at most 30, forward and delete one by one.
    const selection = useMessageSelection(conversation?.id, messages);
    const selectedIds = new Set(selection.selected.map(m => m.id));

    const actionCtx: ActionContext = {
        currentUserId: Number(currentUserId ?? 0),
        convType: conversation?.type ?? 'DIRECT',
        myRole: myMember?.role,
        canPost,
    };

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
        // "Вечірня зоря" runs once per message sent from this device: record them after they mount.
        markStarPlayed(messages);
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
        if (edit) {
            const el = inputRef.current;
            el?.focus();
            el?.setSelectionRange(el.value.length, el.value.length);
        }
    }, [edit]);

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

    // Editing happens in the input (spec §10): the draft is put aside and comes back afterwards.
    const startEdit = (msg: Message) => {
        if (!msg.id || msg.deletedAt || msg.fileUrl) return;
        if (!isWithinEditWindow(msg.createdAt)) return;
        const s = beginEdit(edit ? edit.draftBefore : inputValue, { id: msg.id, content: msg.content });
        setEdit(s.edit);
        setInputValue(s.input);
        setReplyTo(null);
    };
    const cancelEdit = () => {
        if (!edit) return;
        setInputValue(finishEdit(edit, inputValue, 'cancel').input);
        setEdit(null);
    };
    const setReply = (msg: Message | null) => {
        if (msg) cancelEdit();
        setReplyTo(msg);
    };

    // Declared after the handlers it calls (cancelEdit, handleCancelImagePreview).
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            switch (escapeTarget({
                overlayOpen: !!menu || !!confirmDel || !!forwardMsgs,
                selecting: selection.active, editing: !!edit, replying: !!replyTo, searching: isSearchOpen,
            })) {
                case 'selection': selection.clear(); break;
                case 'edit':      cancelEdit(); break;
                case 'reply':     setReplyTo(null); break;
                case 'search':    closeSearch(); break;
                case 'none':      break;
            }
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [edit, replyTo, isSearchOpen, selection, menu, confirmDel, forwardMsgs]);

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

    const copyText = useCallback(async (msg: Message) => {
        const text = msg._payload?.t === 'text' ? msg._payload.body : '';
        try {
            await navigator.clipboard.writeText(text);
            toast(tMsg('copied'));
        } catch {
            toast(tMsg('copy_failed'));
        }
    }, [toast, tMsg]);

    const runAction = (msg: Message, action: MessageAction) => {
        switch (action) {
            case 'reply':   setReply(msg); break;
            case 'edit':    startEdit(msg); break;
            case 'copy':    void copyText(msg); break;
            case 'forward': setForwardMsgs([msg]); break;
            case 'pin':     if (msg.id) pinMessage(msg.id); break;
            case 'select':  selection.start(msg); break;
            case 'delete':  setConfirmDel([msg]); break;
        }
    };

    // One message or a selection, in order; failures stay selected with one toast.
    const handleForward = useCallback(async (targetId: number) => {
        const target = conversations.find(c => c.id === targetId);
        const msgs = forwardMsgs;
        setForwardMsgs(null);
        if (!msgs || !target) return;
        const failed: number[] = [];
        setBusy(true);
        try {
            for (const m of msgs) if (!await forward(m, target)) failed.push(m.id!);
        } finally {
            setBusy(false);
        }
        if (msgs.length === 1) { toast(failed.length ? tChat('forward_failed') : tChat('forwarded')); return; }
        if (failed.length) {
            selection.keepOnly(failed);
            toast(tSel('forward_failed', { failed: failed.length, total: msgs.length }));
        } else {
            selection.clear();
            toast(tChat('forwarded'));
        }
    }, [forwardMsgs, conversations, forward, tChat, tSel, toast, selection]);

    const handleDelete = useCallback(async (msgs: Message[]) => {
        setConfirmDel(null);
        if (!socket) return;
        setBusy(true);
        const { failed } = await deleteMessages(socket, msgs.flatMap(m => m.id ?? [])).finally(() => setBusy(false));
        if (msgs.length > 1) {
            if (failed.length) {
                selection.keepOnly(failed);
                toast(tSel('delete_failed', { failed: failed.length, total: msgs.length }));
            } else {
                selection.clear();
            }
        } else if (failed.length) {
            toast(tSel('delete_failed', { failed: 1, total: 1 }));
        }
    }, [socket, selection, toast, tSel]);
    const selSummary = selectionSummary(selection.selected, actionCtx);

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

        // While editing, the send button saves the edit; it never sends the text as a new message.
        if (edit) {
            const r = finishEdit(edit, inputValue, 'save');
            if (r.command) void editMessage(r.command.messageId, r.command.text);
            setInputValue(r.input);
            setEdit(null);
            return;
        }

        if (inputValue.trim().length > 0) {
            const plaintext = inputValue.trim();
            // Clear the field right away: encryption can take a moment on a phone, and text still in
            // the field invites a second tap. Put it back if the send could not be prepared.
            setInputValue('');
            if (!await sendMessage(plaintext, replyTo?.id, scheduledAt, ttl ?? undefined)) {
                setInputValue(cur => cur === '' ? inputValue : cur);
                return;
            }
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
            if (conversation) setDraft(conversation.id, '');
            setReplyTo(null);
        }
    }, [inputValue, replyTo, sendMessage, conversation, edit, editMessage]);

    // One send at a time: a second tap or a duplicate event while the first send is still being
    // encrypted is dropped instead of sending the same text twice.
    const submitRef = useRef(handleSubmit);
    useEffect(() => { submitRef.current = handleSubmit; }, [handleSubmit]);
    const submitFlight = useRef<ReturnType<typeof singleFlight<Parameters<typeof handleSubmit>>> | null>(null);
    const submitOnce = useCallback((e: React.FormEvent, scheduledAt?: Date | null, ttl?: Ttl | null) => {
        submitFlight.current ??= singleFlight((...args: Parameters<typeof handleSubmit>) => submitRef.current(...args));
        void submitFlight.current(e, scheduledAt, ttl);
    }, []);

    // ── Empty state ──────────────────────────────────────────────────────────────
    if (!conversation) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center">
                <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
                     style={{ background: 'var(--accent-dim)', border: '1px solid var(--border-accent)', boxShadow: '0 0 32px var(--accent-glow)' }}>
                    <Lock size={24} style={{ color: 'var(--accent-bright)' }} />
                </div>
                <p className="text-[15px] font-medium mb-2" style={{ color: 'var(--text-1)' }}>{tChat('empty_title')}</p>
                <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>{tChat('empty_body')}</p>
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
                        {tChat('jump_latest')}
                    </button>
                </div>
            )}

            {/* ── Header (the selection bar takes its place while selecting) ── */}
            {selection.active ? (
                <SelectionBar
                    count={selection.selected.length}
                    atCap={selection.atCap}
                    canForward={selSummary.canForward}
                    canDelete={selSummary.canDelete}
                    deleteBlockedReason={selSummary.deleteBlockedReason}
                    busy={busy}
                    onForward={() => setForwardMsgs(selection.selected)}
                    onDelete={() => setConfirmDel(selection.selected)}
                    onCancel={selection.clear}
                />
            ) : (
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
                unreadOthers={unreadOthers}
                onOpenProfile={() => setShowProfile(true)}
            />
            )}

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

                {/* overflow: clip keeps entry animations (a bubble rising from below, its sparkles) out of
                    the scroll area, so the scroll position does not jump when they end. */}
                <div className="md:max-w-[704px] md:mx-auto" style={{ overflow: 'clip' }}>
                {messages.map((msg: Message, idx: number) => (
                    <MessageItem
                        key={messageKey(msg, idx)}
                        entry={entryAnimation(msg, currentUserId, starPlayed)}
                        msg={msg}
                        prevMsg={idx > 0 ? messages[idx - 1] : null}
                        nextMsg={idx < messages.length - 1 ? messages[idx + 1] : null}
                        currentUserId={currentUserId}
                        isGroup={!!isGroup}
                        isChannel={!!isChannel}
                        isSearchOpen={isSearchOpen}
                        searchQuery={query}
                        jumpTarget={jumpTarget}
                        firstUnreadId={firstUnreadId}
                        msgRefsMap={msgRefsMap}
                        onRegisterRef={registerMsgRef}
                        onSetReplyTo={setReply}
                        onToggleReaction={toggleReaction}
                        onOpenMenu={openMenu}
                        menuOpen={menu?.msg.id !== undefined && menu.msg.id === msg.id}
                        canReply={canPost}
                        selecting={selection.active}
                        selected={msg.id !== undefined && selectedIds.has(msg.id)}
                        onToggleSelect={selection.toggle}
                    />
                ))}
                </div>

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
                onInputChange={changeInput}
                onSubmit={submitOnce}
                onSetReplyTo={setReply}
                editing={edit ? { messageId: edit.messageId, original: edit.original } : null}
                onCancelEdit={cancelEdit}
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

            {/* Long-press menu: the chat dims and blurs, the message lifts above it (MessageItem menuOpen). */}
            {menu && (
                <>
                    <div className="absolute inset-0 z-40 backdrop-blur-[3px]" style={{ background: 'rgba(6,4,15,0.45)' }} aria-hidden="true" />
                    <MessageMenu
                        at={menu.at}
                        actions={messageActions(menu.msg, actionCtx)}
                        onAction={a => runAction(menu.msg, a)}
                        onReact={emoji => { if (menu.msg.id) toggleReaction(menu.msg.id, emoji); }}
                        onClose={closeMenu}
                    />
                </>
            )}

            {confirmDel && (
                <ConfirmDialog
                    title={confirmDel.length > 1 ? tSel('delete_title', { count: confirmDel.length }) : tMsg('delete_title')}
                    body={confirmDel.length > 1 ? tSel('delete_body') : tMsg('delete_body')}
                    confirmLabel={tMsg('actions.delete')}
                    cancelLabel={tChat('forward_cancel')}
                    danger
                    onConfirm={() => { void handleDelete(confirmDel); }}
                    onCancel={() => setConfirmDel(null)}
                />
            )}

            {forwardMsgs && (
                <ForwardModal
                    conversations={conversations}
                    currentUserId={currentUserId}
                    onForward={id => { void handleForward(id); }}
                    onClose={() => setForwardMsgs(null)}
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