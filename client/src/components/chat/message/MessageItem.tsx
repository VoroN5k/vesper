'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslations } from 'next-intl';
import {
    Reply, Forward, Pin, SmilePlus, Pencil, Trash2, Check, X, Calendar, Flame,
} from 'lucide-react';
import { Avatar }              from '@/src/components/chat/Avatar';
import { EmojiPicker }         from '@/src/components/chat/EmojiPicker';
import { VoiceBubble }         from '@/src/components/chat/VoiceBubble';
import { LinkPreview }         from '@/src/components/chat/LinkPreview';
import { FileBubble }          from './FileBubble';
import { GifBubble }           from './GifBubble';
import { StickerBubble }       from './StickerBubble';
import { ReplyBubble, ForwardBubble } from './ReplyForwardBubble';
import { ReactionsRow }        from './ReactionsRow';
import { MessageStatus }       from './MessageStatus';
import { HighlightText }       from './HighlightText';
import { formatTime, formatDateSep, isWithinEditWindow } from '@/src/lib/chatFormatters';
import { expiryDeadline }      from '@/src/lib/v4/expiry';
import { Message }             from '@/src/types/conversation.types';

export interface MessageItemProps {
    msg:              Message;
    prevMsg:          Message | null;
    currentUserId:    number | string | undefined;
    isGroup:          boolean;
    isChannel:        boolean;
    canPin:           boolean;
    isSearchOpen:     boolean;
    searchQuery:      string;
    jumpTarget:       number | null;
    firstUnreadId:    number | null;
    hoveredKey:       string | null;
    editingId:        number | null;
    editingContent:   string;
    confirmDelId:     number | null;
    pickerKey:        string | null;
    msgRefsMap:       React.MutableRefObject<Record<number, HTMLDivElement | null>>;
    /** Registers this message's DOM node with the owner of msgRefsMap. */
    onRegisterRef:    (messageId: number, el: HTMLDivElement | null) => void;
    editInputRef:     React.RefObject<HTMLInputElement | null>;
    onHover:          (key: string | null) => void;
    onSetReplyTo:     (msg: Message) => void;
    /** Shown for readable messages without a self-destruct timer. */
    onForwardMsg?:    (msg: Message) => void;
    onPinMessage:     (msgId: number) => void;
    onPickerKey:      (key: string | null) => void;
    onToggleReaction: (msgId: number, emoji: string) => void;
    onConfirmDelete:  (id: number | null) => void;
    onStartEdit:      (msg: Message) => void;
    onSubmitEdit:     (id: number) => void;
    onCancelEdit:     () => void;
    onEditContent:    (v: string) => void;
    onDeleteMessage:  (msgId: number) => void;
}

const URL_RE = /https?:\/\/[^\s<>"]+/;

// ── Date separator ─────────────────────────────────────────────────────────────
function DateSeparator({ label }: { label: string }) {
    return (
        <div className="flex items-center gap-3 my-5 px-6 select-none">
            <div className="flex-1 h-px" style={{ background: 'var(--border)' }} />
            <span
                className="text-[11px] px-3 py-1 rounded-full"
                style={{
                    color: 'var(--text-3)',
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border)',
                }}
            >
        {label}
      </span>
            <div className="flex-1 h-px" style={{ background: 'var(--border)' }} />
        </div>
    );
}

// ── Unread divider ─────────────────────────────────────────────────────────────
function UnreadDivider() {
    return (
        <div className="flex items-center gap-3 my-4 px-6 select-none">
            <div className="flex-1 h-px" style={{ background: 'rgba(124,77,255,0.2)' }} />
            <span
                className="text-[10px] font-medium px-2.5 py-0.5 rounded-full"
                style={{
                    color: 'rgba(157,119,255,0.8)',
                    background: 'rgba(124,77,255,0.1)',
                    border: '1px solid rgba(124,77,255,0.18)',
                }}
            >
        New messages
      </span>
            <div className="flex-1 h-px" style={{ background: 'rgba(124,77,255,0.2)' }} />
        </div>
    );
}

// ── Self-destruct timer (display only: useMessages hides the message at the deadline) ──
function DestructCountdown({ deadline }: { deadline: number }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const tid = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(tid);
    }, []);
    const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
    const fmt = (sec: number) => sec >= 86400 ? `${Math.floor(sec / 86400)}d` : sec >= 3600 ? `${Math.floor(sec / 3600)}h` : sec >= 60 ? `${Math.floor(sec / 60)}m` : `${sec}s`;
    const isUrgent = remaining <= 10;
    const isMid    = remaining <= 60;

    return (
        <div
            className="flex items-center gap-0.5 text-[10px] font-mono"
            style={{ color: isUrgent ? 'var(--red)' : isMid ? 'var(--amber)' : 'var(--text-3)' }}
        >
            <Flame size={9} />
            <span>{fmt(remaining)}</span>
        </div>
    );
}

// ── Action button ──────────────────────────────────────────────────────────────
function ActionBtn({
                       onClick, children, danger,
                   }: {
    onClick: (e: React.MouseEvent) => void;
    children: React.ReactNode;
    danger?: boolean;
}) {
    return (
        <button
            onClick={onClick}
            className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-all duration-100"
            style={{ color: 'var(--text-3)' }}
            onMouseEnter={e => {
                (e.currentTarget as HTMLElement).style.background = danger
                    ? 'rgba(255,77,106,0.1)'
                    : 'rgba(255,255,255,0.06)';
                (e.currentTarget as HTMLElement).style.color = danger ? 'var(--red)' : 'var(--text-1)';
            }}
            onMouseLeave={e => {
                (e.currentTarget as HTMLElement).style.background = 'transparent';
                (e.currentTarget as HTMLElement).style.color = 'var(--text-3)';
            }}
        >
            {children}
        </button>
    );
}

// ── Main component ─────────────────────────────────────────────────────────────
export function MessageItem(props: Readonly<MessageItemProps>) {
    const {
        msg, prevMsg, currentUserId, isGroup, isChannel, canPin,
        isSearchOpen, searchQuery, jumpTarget, firstUnreadId,
        hoveredKey, editingId, editingContent, confirmDelId, pickerKey,
        msgRefsMap, onRegisterRef, editInputRef,
        onHover, onSetReplyTo, onForwardMsg, onPinMessage, onPickerKey,
        onToggleReaction, onConfirmDelete, onStartEdit, onSubmitEdit,
        onCancelEdit, onEditContent, onDeleteMessage,
    } = props;

    const tMsg       = useTranslations('message');
    const isMe       = String(msg.senderId) === String(currentUserId);
    const isDeleted  = !!msg.deletedAt;
    const isEdited   = !!msg.editedAt && !isDeleted;
    // Everything shown comes from the decrypted (or public p1/p2) payload, never from clear columns.
    const payload    = isDeleted ? undefined : msg._payload;
    const file       = payload?.t === 'file' ? payload : null;
    const isVoice    = !!file && file.mime.startsWith('audio/') && file.meta?.duration !== undefined;
    const hasFile    = !!file && !isVoice;
    const isImage    = hasFile && file.mime.startsWith('image/');
    const isSticker  = payload?.t === 'sticker';
    const msgKey     = msg.id ? `msg-${msg.id}` : `tmp-${msg.createdAt}`;
    const isHovered  = hoveredKey === msgKey;
    const isConfirm  = msg.id != null && confirmDelId === msg.id;
    const isEditing  = msg.id != null && editingId === msg.id;
    const isPickerOn = pickerKey === msgKey;
    const isJump     = msg.id != null && jumpTarget === msg.id;
    const canEdit    = isMe && !isDeleted && !!msg.id && payload?.t === 'text' && isWithinEditWindow(msg.createdAt);
    const showAct    = isHovered || isConfirm || isPickerOn;
    const showSep    = !prevMsg || new Date(msg.createdAt).toDateString() !== new Date(prevMsg.createdAt).toDateString();
    const showSender = !isMe && (isGroup || isChannel);
    const showUnread = !!firstUnreadId && msg.id === firstUnreadId && !isMe;
    const isScheduled = !!msg.scheduledAt && new Date(msg.scheduledAt) > new Date();
    const deadline   = payload ? expiryDeadline(
        { createdAt: String(msg.createdAt), scheduledAt: msg.scheduledAt ?? null, expiresAt: msg.expiresAt ?? null },
        payload.ttl,
    ) : null;
    // Link previews only in public channels: in E2E chats a preview request would leak the URL.
    const previewUrl = isChannel && payload?.t === 'text' ? payload.body.match(URL_RE)?.[0] ?? null : null;
    const msgUrls    = previewUrl ? [previewUrl] : [];
    const canForward = !!onForwardMsg && !!payload && payload.ttl === undefined;
    void onDeleteMessage;

    // ── Swipe-to-reply ──────────────────────────────────────────────────────────
    const SWIPE_THRESHOLD = 64;
    const [swipeOffset,   setSwipeOffset]   = useState(0);
    const [swipeAnimated, setSwipeAnimated] = useState(false);
    const swipeTouchX  = useRef(0);
    const swipeTouchY  = useRef(0);
    const swipeIsHoriz = useRef(false);
    const swipeHaptic  = useRef(false);
    const swipeThresh  = useRef(false);
    const swipeProgress = Math.min(Math.abs(swipeOffset) / SWIPE_THRESHOLD, 1);

    const handleSwipeStart = useCallback((e: React.TouchEvent) => {
        swipeTouchX.current  = e.touches[0].clientX;
        swipeTouchY.current  = e.touches[0].clientY;
        swipeIsHoriz.current = false;
        swipeHaptic.current  = false;
        swipeThresh.current  = false;
        setSwipeAnimated(false);
    }, []);

    const handleSwipeMove = useCallback((e: React.TouchEvent) => {
        if (!msg.id || isDeleted || isEditing) return;
        const dx = e.touches[0].clientX - swipeTouchX.current;
        const dy = Math.abs(e.touches[0].clientY - swipeTouchY.current);
        if (dx > 0) return;
        if (!swipeIsHoriz.current) {
            if (dy > Math.abs(dx) + 4) return;
            if (Math.abs(dx) < 6) return;
            swipeIsHoriz.current = true;
        }
        const raw    = Math.abs(dx);
        const damped = raw <= SWIPE_THRESHOLD
            ? raw
            : SWIPE_THRESHOLD + (raw - SWIPE_THRESHOLD) * 0.25;
        setSwipeOffset(-damped);
        if (raw >= SWIPE_THRESHOLD && !swipeHaptic.current) {
            swipeHaptic.current = true;
            swipeThresh.current = true;
            navigator.vibrate?.(30);
        }
        if (raw < SWIPE_THRESHOLD - 10) swipeThresh.current = false;
    }, [msg.id, isDeleted, isEditing]);

    const handleSwipeEnd = useCallback(() => {
        if (!swipeIsHoriz.current) return;
        if (swipeThresh.current) onSetReplyTo(msg);
        swipeIsHoriz.current = false;
        swipeThresh.current  = false;
        setSwipeAnimated(true);
        setSwipeOffset(0);
        setTimeout(() => setSwipeAnimated(false), 400);
    }, [msg, onSetReplyTo]);

    return (
        <>
            {showSep && <DateSeparator label={formatDateSep(msg.createdAt)} />}
            {showUnread && <UnreadDivider />}

            <div
                ref={el => { if (msg.id) onRegisterRef(msg.id, el); }}
                className={`flex flex-col mb-1 px-4 msg-appear ${isMe ? 'items-end' : 'items-start'}`}
                onMouseEnter={() => onHover(msgKey)}
                onMouseLeave={() => onHover(null)}
            >
                {/* Sender name (group/channel, not mine) */}
                {showSender && !isDeleted && (
                    <div className="flex items-center gap-1.5 mb-1 ml-1">
                        {msg.sender && <Avatar user={msg.sender} size="sm" className="w-4 h-4" />}
                        <span
                            className="text-[11px] font-medium"
                            style={{ color: 'var(--accent-bright)' }}
                        >
              {msg.sender?.nickname ?? ''}
            </span>
                    </div>
                )}

                <div className={`flex items-end gap-2 max-w-[88%] md:max-w-[75%] ${isMe ? 'flex-row' : 'flex-row-reverse'}`}>

                    {/* ── Action toolbar (desktop only — on mobile it breaks layout) ── */}
                    {!isDeleted && msg.id && !isEditing && (
                        <div
                            className="hidden md:flex items-center gap-0.5 transition-all duration-150 shrink-0"
                            style={{
                                opacity: showAct ? 1 : 0,
                                pointerEvents: showAct ? 'auto' : 'none',
                                transform: showAct ? 'translateY(0)' : 'translateY(4px)',
                            }}
                        >
                            <div
                                className="flex items-center gap-0.5 rounded-xl px-1 py-1"
                                style={{
                                    background: 'var(--bg-elevated)',
                                    border: '1px solid var(--border)',
                                    boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
                                }}
                            >
                                <ActionBtn onClick={e => { e.stopPropagation(); onSetReplyTo(msg); }}>
                                    <Reply size={13} />
                                </ActionBtn>
                                {canForward && (
                                    <ActionBtn onClick={e => { e.stopPropagation(); onForwardMsg!(msg); }}>
                                        <Forward size={13} />
                                    </ActionBtn>
                                )}
                                {canPin && (isGroup || isChannel) && (
                                    <ActionBtn onClick={e => { e.stopPropagation(); onPinMessage(msg.id!); }}>
                                        <Pin size={13} />
                                    </ActionBtn>
                                )}

                                {/* Emoji picker */}
                                <div className="relative">
                                    <ActionBtn
                                        onClick={e => { e.stopPropagation(); onPickerKey(isPickerOn ? null : msgKey); }}
                                    >
                                        <SmilePlus size={13} />
                                    </ActionBtn>
                                    {isPickerOn && (
                                        <div className={`absolute z-50 bottom-full mb-2 ${isMe ? 'right-0' : 'left-0'}`}>
                                            <EmojiPicker
                                                align={isMe ? 'right' : 'left'}
                                                onSelect={em => onToggleReaction(msg.id!, em)}
                                                onClose={() => onPickerKey(null)}
                                            />
                                        </div>
                                    )}
                                </div>

                                {/* Edit / delete (only mine) */}
                                {isMe && (
                                    isConfirm ? (
                                        <div
                                            className="flex items-center gap-1.5 px-2"
                                            onClick={e => e.stopPropagation()}
                                        >
                                            <span className="text-[10px]" style={{ color: 'var(--text-3)' }}>Delete?</span>
                                            <button
                                                onClick={e => { e.stopPropagation(); onDeleteMessage(msg.id!); onConfirmDelete(null); }}
                                                className="cursor-pointer transition-colors duration-100"
                                                style={{ color: 'var(--red)' }}
                                            >
                                                <Check size={13} />
                                            </button>
                                            <button
                                                onClick={e => { e.stopPropagation(); onConfirmDelete(null); }}
                                                className="cursor-pointer transition-colors duration-100"
                                                style={{ color: 'var(--text-3)' }}
                                            >
                                                <X size={13} />
                                            </button>
                                        </div>
                                    ) : (
                                        <>
                                            {canEdit && (
                                                <ActionBtn onClick={() => onStartEdit(msg)}>
                                                    <Pencil size={13} />
                                                </ActionBtn>
                                            )}
                                            <ActionBtn
                                                onClick={e => { e.stopPropagation(); onConfirmDelete(msg.id!); }}
                                                danger
                                            >
                                                <Trash2 size={13} />
                                            </ActionBtn>
                                        </>
                                    )
                                )}
                            </div>
                        </div>
                    )}

                    {/* ── Bubble (swipe-to-reply wrapper) ── */}
                    <div
                        className="relative"
                        style={{ touchAction: 'pan-y' }}
                        onTouchStart={handleSwipeStart}
                        onTouchMove={handleSwipeMove}
                        onTouchEnd={handleSwipeEnd}
                        onTouchCancel={handleSwipeEnd}
                    >
                        {/* Reply icon revealed by swipe */}
                        {swipeProgress > 0.05 && !isDeleted && msg.id && (
                            <div
                                className="absolute top-1/2 right-0 w-8 h-8 rounded-full flex items-center justify-center pointer-events-none"
                                style={{
                                    transform: `translateY(-50%) scale(${Math.min(0.3 + swipeProgress * 0.7, 1)})`,
                                    opacity:   Math.min(swipeProgress * 1.6, 1),
                                    background: `rgba(124,77,255,${0.1 + swipeProgress * 0.12})`,
                                    border:     `1px solid rgba(124,77,255,${swipeProgress * 0.45})`,
                                    zIndex: 0,
                                }}
                            >
                                <Reply size={14} style={{ color: 'var(--accent)' }} />
                            </div>
                        )}

                        <div
                            className="flex flex-col break-words transition-all duration-200"
                        style={{
                            maxWidth: '100%',
                            padding: isSticker ? '0' : isImage ? '4px' : isVoice ? '10px 12px' : '9px 14px',
                            borderRadius: isMe ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                            background: isSticker
                                ? 'transparent'
                                : isDeleted
                                    ? 'rgba(255,255,255,0.02)'
                                    : isMe
                                        ? 'linear-gradient(145deg, rgba(110,65,255,0.55) 0%, rgba(80,40,200,0.38) 100%)'
                                        : 'rgba(255,255,255,0.09)',
                            border: isSticker
                                ? 'none'
                                : isDeleted
                                    ? '1px solid var(--border)'
                                    : isMe
                                        ? '1px solid rgba(140,90,255,0.35)'
                                        : '1px solid rgba(255,255,255,0.1)',
                            boxShadow: isSticker ? 'none' : isMe && !isDeleted
                                ? '0 2px 16px rgba(100,60,255,0.18)'
                                : '0 2px 8px rgba(0,0,0,0.18)',
                            outline: isJump ? '2px solid rgba(251,191,36,0.5)' : 'none',
                            outlineOffset: '2px',
                            opacity: isDeleted ? 0.5 : 1,
                            fontStyle: isDeleted ? 'italic' : 'normal',
                            position: 'relative', zIndex: 1,
                            transform: `translateX(${swipeOffset}px)`,
                            transition: swipeOffset !== 0
                                ? 'none'
                                : swipeAnimated
                                    ? 'transform 0.38s cubic-bezier(0.34,1.56,0.64,1)'
                                    : undefined,
                        }}
                        onDoubleClick={() => canEdit && !isEditing && onStartEdit(msg)}
                    >
                        {isDeleted ? (
                            <span className="text-[13px]" style={{ color: 'var(--text-3)' }}>
                Message deleted
              </span>
                        ) : isEditing ? (
                            <div className="flex items-center gap-2" style={{ minWidth: '180px' }}>
                                <input
                                    ref={editInputRef}
                                    value={editingContent}
                                    onChange={e => onEditContent(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onSubmitEdit(msg.id!); } }}
                                    className="flex-1 bg-transparent outline-none text-[14px] min-w-0"
                                    style={{ color: 'var(--text-1)', caretColor: 'var(--accent)' }}
                                />
                                <div className="flex gap-1 shrink-0">
                                    <button
                                        onClick={() => onSubmitEdit(msg.id!)}
                                        className="w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
                                        style={{ background: 'var(--accent-dim)', border: '1px solid var(--border-accent)' }}
                                    >
                                        <Check size={11} style={{ color: 'var(--accent-bright)' }} />
                                    </button>
                                    <button
                                        onClick={onCancelEdit}
                                        className="w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
                                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border)' }}
                                    >
                                        <X size={11} style={{ color: 'var(--text-3)' }} />
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <>
                                {payload?.fwd && <ForwardBubble name={payload.fwd.name} isMe={isMe} />}
                                {msg.replyTo       && (
                                    <ReplyBubble
                                        reply={msg.replyTo}
                                        isMe={isMe}
                                        onScrollTo={msg.replyTo.id ? () => {
                                            const el = msgRefsMap.current[msg.replyTo!.id!];
                                            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                        } : undefined}
                                    />
                                )}

                                {isVoice && file && msg.fileUrl && (
                                    <VoiceBubble fileUrl={msg.fileUrl} file={file} isMe={isMe} localSrc={msg._localBlobUrl} />
                                )}
                                {hasFile && file && msg.fileUrl && (
                                    <FileBubble fileUrl={msg.fileUrl} file={file} isMe={isMe} localSrc={msg._localBlobUrl} />
                                )}
                                {msg._undecryptable && !isDeleted ? (
                                    <span className="text-[13px] italic" style={{ color: 'var(--text-3)' }}>
                                        {msg._decryptState === 'waiting' ? tMsg('waiting_for_key') : tMsg('cannot_decrypt')}
                                    </span>
                                ) : payload?.t === 'sticker' ? (
                                    <StickerBubble id={payload.id} />
                                ) : payload?.t === 'gif' ? (
                                    <GifBubble id={payload.id} />
                                ) : msg.content && !isVoice ? (
                                    <span
                                        className="text-[14px] leading-relaxed"
                                        style={{
                                            color: isMe ? 'rgba(238,238,255,0.92)' : 'var(--text-1)',
                                            marginTop: hasFile && !isImage ? '6px' : isImage ? '4px' : 0,
                                        }}
                                    >
                    {isSearchOpen && searchQuery.trim().length >= 2
                        ? <HighlightText text={msg.content} query={searchQuery} />
                        : msg.content}
                  </span>
                                ) : null}
                                {msgUrls.map(url => <LinkPreview key={url} url={url} isMe={isMe} />)}
                            </>
                        )}

                        {/* ── Meta row ── */}
                        {!isEditing && (
                            <div
                                className="flex items-center gap-1.5 self-end flex-wrap mt-1"
                                style={{ marginRight: isImage ? '-2px' : 0 }}
                            >
                                {deadline !== null && !isDeleted && <DestructCountdown deadline={deadline} />}
                                {isScheduled && msg.scheduledAt && (
                                    <Calendar size={9} style={{ color: 'var(--text-3)' }} />
                                )}
                                {isEdited && (
                                    <span className="text-[10px]" style={{ color: isMe ? 'rgba(238,238,255,0.4)' : 'var(--text-3)' }}>
                    edited
                  </span>
                                )}
                                <span
                                    className="text-[10px] font-mono"
                                    style={{ color: isMe ? 'rgba(238,238,255,0.38)' : 'var(--text-3)' }}
                                >
                  {formatTime(msg.createdAt)}
                </span>
                                {isMe && !isDeleted && <MessageStatus msg={msg} />}
                                {isMe && !isDeleted && (isGroup || isChannel) && msg.readBy && msg.readBy.length > 0 && (
                                    <span
                                        className="text-[9px]"
                                        style={{ color: 'rgba(238,238,255,0.38)' }}
                                        title={msg.readBy.map(r => r.nickname).join(', ')}
                                    >
                    👁 {msg.readBy.length}
                  </span>
                                )}
                            </div>
                        )}
                    </div>
                    </div>{/* /swipe-wrapper */}
                </div>

                {/* ── Reactions ── */}
                <ReactionsRow
                    reactions={msg.reactions ?? []}
                    currentUserId={currentUserId!}
                    onToggle={em => msg.id && onToggleReaction(msg.id, em)}
                />
            </div>
        </>
    );
}

// ── Skeleton ───────────────────────────────────────────────────────────────────
export function MessageSkeleton({ isMe }: { isMe?: boolean }) {
    // Random width picked once per skeleton, not on every render.
    const [width] = useState(() => isMe ? 160 + Math.random() * 80 : 180 + Math.random() * 100);
    return (
        <div className={`flex flex-col mb-3 px-4 ${isMe ? 'items-end' : 'items-start'}`}>
            <div
                className="skeleton"
                style={{
                    width: `${width}px`,
                    height: '38px',
                    borderRadius: isMe ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                }}
            />
        </div>
    );
}