'use client';

import { CallBubble } from './CallBubble';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Reply, SmilePlus, Calendar, Flame, Check } from 'lucide-react';
import { Avatar }              from '@/src/components/chat/Avatar';
import { VoiceBubble }         from '@/src/components/chat/VoiceBubble';
import { LinkPreview }         from '@/src/components/chat/LinkPreview';
import { FileBubble }          from './FileBubble';
import { GifBubble }           from './GifBubble';
import { StickerBubble }       from './StickerBubble';
import { ReplyBubble, ForwardBubble } from './ReplyForwardBubble';
import { ReactionsRow }        from './ReactionsRow';
import { MessageStatus }       from './MessageStatus';
import { HighlightText }       from './HighlightText';
import { EveningStar }         from './EveningStar';
import type { EntryAnimation } from '@/src/lib/chat/sendAnimation';
import { formatTime, formatDateSep } from '@/src/lib/chatFormatters';
import { expiryDeadline }      from '@/src/lib/v4/expiry';
import { lockAxis, rubberBand, REPLY_SWIPE_PX } from '@/src/lib/ui/gestures';
import { useLongPress, type PressPoint } from '@/src/hooks/useLongPress';
import { Message }             from '@/src/types/conversation.types';

export interface MessageItemProps {
    msg:              Message;
    prevMsg:          Message | null;
    /** The next message, to tell whether this bubble ends a run from one sender (tail corner). */
    nextMsg:          Message | null;
    currentUserId:    number | string | undefined;
    isGroup:          boolean;
    isChannel:        boolean;
    isSearchOpen:     boolean;
    searchQuery:      string;
    jumpTarget:       number | null;
    firstUnreadId:    number | null;
    msgRefsMap:       React.MutableRefObject<Record<number, HTMLDivElement | null>>;
    /** Registers this message's DOM node with the owner of msgRefsMap. */
    onRegisterRef:    (messageId: number, el: HTMLDivElement | null) => void;
    onSetReplyTo:     (msg: Message) => void;
    onToggleReaction: (msgId: number, emoji: string) => void;
    /** Long-press, right-click or the 🙂 hover button: the message menu (MessageMenu, owned by ChatArea). */
    onOpenMenu:       (msg: Message, at: PressPoint) => void;
    /** This message's menu is open: the bubble lifts above the dimmed chat. */
    menuOpen:         boolean;
    /** False where the user cannot post (channel members): no swipe or double-click reply. */
    canReply:         boolean;
    /** Multi-select is on: a tap toggles the message; menu, reply gestures and hover buttons are off. */
    selecting:        boolean;
    selected:         boolean;
    onToggleSelect:   (msg: Message) => void;
    /** How the bubble appears; read once at mount, so the server echo never replays it. */
    entry:            EntryAnimation;
}

const URL_RE = /https?:\/\/[^\s<>"]+/;
const RADIUS = 16;
const TAIL = 5;

const sameSender = (a: Message | null, b: Message) =>
    !!a && String(a.senderId) === String(b.senderId) && !a.deletedAt === !b.deletedAt
    && new Date(a.createdAt).toDateString() === new Date(b.createdAt).toDateString();

// ── Day separator and unread divider: small glass pills ─────────────────────────
function Pill({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
    return (
        <div className="flex justify-center my-3 select-none">
            <span className="glass text-[12px] px-3 py-1 rounded-full"
                  style={{ color: accent ? 'var(--highlight)' : 'var(--text-2)' }}>
                {children}
            </span>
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
        <div className="flex items-center gap-0.5 text-[10px] font-mono"
             style={{ color: isUrgent ? 'var(--red)' : isMid ? 'var(--amber)' : 'var(--text-3)' }}>
            <Flame size={9} />
            <span>{fmt(remaining)}</span>
        </div>
    );
}

// ── Swipe to reply (touch): the bubble follows a left swipe; past the threshold a release replies ──
function useSwipeReply(enabled: boolean, onReply: () => void) {
    const [offset, setOffset] = useState(0);
    const [settling, setSettling] = useState(false);
    const start = useRef<{ x: number; y: number } | null>(null);
    const axis = useRef<'x' | 'y' | null>(null);
    const past = useRef(false);

    const onTouchStart = useCallback((e: React.TouchEvent) => {
        if (!enabled) return;
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        axis.current = null;
        past.current = false;
        setSettling(false);
    }, [enabled]);

    const onTouchMove = useCallback((e: React.TouchEvent) => {
        const s = start.current;
        if (!s) return;
        const dx = e.touches[0].clientX - s.x;
        if (axis.current === null) axis.current = lockAxis(dx, e.touches[0].clientY - s.y);
        if (axis.current !== 'x') { if (axis.current === 'y') start.current = null; return; }
        const left = Math.min(0, dx);
        setOffset(rubberBand(left, REPLY_SWIPE_PX));
        const nowPast = -left >= REPLY_SWIPE_PX;
        if (nowPast && !past.current) navigator.vibrate?.(30);
        past.current = nowPast;
    }, []);

    const onTouchEnd = useCallback(() => {
        const wasSwipe = start.current !== null && axis.current === 'x';
        start.current = null;
        if (!wasSwipe) return;
        if (past.current) onReply();
        past.current = false;
        setSettling(true);
        setOffset(0);
    }, [onReply]);

    return {
        offset, settling, progress: Math.min(Math.abs(offset) / REPLY_SWIPE_PX, 1),
        handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd },
    };
}

// ── Main component ─────────────────────────────────────────────────────────────
export function MessageItem(props: Readonly<MessageItemProps>) {
    const {
        msg, prevMsg, nextMsg, currentUserId, isGroup, isChannel,
        isSearchOpen, searchQuery, jumpTarget, firstUnreadId,
        msgRefsMap, onRegisterRef, onSetReplyTo, onToggleReaction, onOpenMenu, menuOpen, canReply,
        selecting, selected, onToggleSelect,
    } = props;
    const [entry] = useState(props.entry);

    const tMsg       = useTranslations('message');
    const tSel       = useTranslations('select');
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
    const isJump     = msg.id != null && jumpTarget === msg.id;
    const actionable = msg.id != null && !isDeleted;
    // Menu, reply gestures and hover buttons; all off while selecting (a tap toggles instead).
    const interactive = actionable && !selecting;
    const showSep    = !prevMsg || new Date(msg.createdAt).toDateString() !== new Date(prevMsg.createdAt).toDateString();
    const runStart   = showSep || !sameSender(prevMsg, msg);
    const hasTail    = !sameSender(nextMsg, msg);
    const showSender = !isMe && (isGroup || isChannel) && runStart;
    const showUnread = !!firstUnreadId && msg.id === firstUnreadId && !isMe;
    const isScheduled = !!msg.scheduledAt && new Date(msg.scheduledAt) > new Date();
    const deadline   = payload ? expiryDeadline(
        { createdAt: String(msg.createdAt), scheduledAt: msg.scheduledAt ?? null, expiresAt: msg.expiresAt ?? null },
        payload.ttl,
    ) : null;
    // Link previews only in public channels: in E2E chats a preview request would leak the URL.
    const previewUrl = isChannel && payload?.t === 'text' ? payload.body.match(URL_RE)?.[0] ?? null : null;

    const openMenu = useCallback((at: PressPoint) => { if (interactive) onOpenMenu(msg, at); }, [interactive, onOpenMenu, msg]);
    const press = useLongPress(openMenu);
    const reply = useCallback(() => onSetReplyTo(msg), [onSetReplyTo, msg]);
    const swipe = useSwipeReply(interactive && canReply, reply);

    // Plain text (no file, voice, sticker, GIF or preview): the time goes at the end of the last line.
    const isTextOnly = !isDeleted && !msg._undecryptable && payload?.t === 'text' && !!msg.content && !previewUrl;

    const radius = isMe
        ? `${RADIUS}px ${RADIUS}px ${hasTail ? TAIL : RADIUS}px ${RADIUS}px`
        : `${RADIUS}px ${RADIUS}px ${RADIUS}px ${hasTail ? TAIL : RADIUS}px`;

    const metaItems = (
        <>
            {deadline !== null && !isDeleted && <DestructCountdown deadline={deadline} />}
            {isScheduled && msg.scheduledAt && <Calendar size={9} style={{ color: 'var(--text-3)' }} />}
            {isEdited && (
                <span className="text-[11px]" style={{ color: isMe ? 'rgba(255,255,255,0.7)' : 'var(--text-3)' }}>
                    {tMsg('edited')}
                </span>
            )}
            <span className="text-[11px] tabular-nums" style={{ color: isMe ? 'rgba(255,255,255,0.7)' : 'var(--text-3)' }}>
                {formatTime(msg.createdAt)}
            </span>
            {isMe && !isDeleted && <MessageStatus msg={msg} />}
            {isMe && !isDeleted && (isGroup || isChannel) && msg.readBy && msg.readBy.length > 0 && (
                <span className="text-[10px]" style={{ color: 'rgba(255,255,255,0.7)' }}
                      title={msg.readBy.map(r => r.nickname).join(', ')}>
                    👁 {msg.readBy.length}
                </span>
            )}
        </>
    );

    const hoverButton = (label: string, onClick: (e: React.MouseEvent<HTMLButtonElement>) => void, icon: React.ReactNode) => (
        <button type="button" aria-label={label} onClick={onClick}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer glass"
                style={{ color: 'var(--text-2)' }}>
            {icon}
        </button>
    );

    return (
        <>
            {showSep && <Pill>{formatDateSep(msg.createdAt)}</Pill>}
            {showUnread && <Pill accent>{tMsg('new_messages')}</Pill>}

            <div
                ref={el => { if (msg.id) onRegisterRef(msg.id, el); }}
                className={`group relative flex flex-col px-3 md:px-4 ${entry === 'star' ? 'msg-star' : 'msg-appear'} ${isMe ? 'items-end' : 'items-start'} ${hasTail ? 'mb-2.5' : 'mb-[5px]'} ${selecting ? 'pl-11 md:pl-12 cursor-pointer' : ''}`}
                style={menuOpen ? { position: 'relative', zIndex: 50 } : selected ? { background: 'rgba(255,255,255,0.06)' } : undefined}
                onClick={selecting && actionable ? () => onToggleSelect(msg) : undefined}
            >
                {selecting && actionable && (
                    <span role="checkbox" aria-checked={selected} aria-label={tSel('select_message')}
                          className="absolute left-3 md:left-4 bottom-2 w-6 h-6 rounded-full flex items-center justify-center"
                          style={{ background: selected ? 'var(--star)' : 'transparent', border: selected ? 'none' : '2px solid var(--text-3)' }}>
                        {selected && <Check size={14} className="text-white" />}
                    </span>
                )}
                {/* Sender name (group/channel, not mine) at the start of a run */}
                {showSender && !isDeleted && (
                    <div className="flex items-center gap-1.5 mb-1 ml-2">
                        {msg.sender && <Avatar user={msg.sender} size="sm" className="w-4 h-4" />}
                        <span className="text-[12px] font-medium" style={{ color: 'var(--highlight)' }}>
                            {msg.sender?.nickname ?? ''}
                        </span>
                    </div>
                )}

                <div className={`relative flex items-end gap-2 max-w-[86%] md:max-w-[75%] ${isMe ? 'flex-row' : 'flex-row-reverse'}`}>
                    {/* Desktop hover buttons: reply and the menu (reactions + actions) */}
                    {interactive && (
                        <div className="hidden md:flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
                            {canReply && hoverButton(tMsg('reply_here'), () => reply(), <Reply size={15} />)}
                            {hoverButton(tMsg('react'), e => {
                                const r = e.currentTarget.getBoundingClientRect();
                                openMenu({ clientX: r.left, clientY: r.bottom });
                            }, <SmilePlus size={15} />)}
                        </div>
                    )}

                    <div className="relative min-w-0" style={{ touchAction: 'pan-y' }} {...swipe.handlers}>
                        {/* ↩ revealed by the swipe */}
                        {swipe.progress > 0.05 && (
                            <div className="absolute top-1/2 right-0 w-8 h-8 rounded-full flex items-center justify-center pointer-events-none glass"
                                 style={{ transform: `translateY(-50%) scale(${0.4 + swipe.progress * 0.6})`, opacity: swipe.progress, zIndex: 0 }}>
                                <Reply size={14} style={{ color: 'var(--highlight)' }} />
                            </div>
                        )}

                        {entry === 'star' && <EveningStar />}
                        <div
                            data-bubble
                            data-tail={hasTail ? 'true' : 'false'}
                            data-lifted={menuOpen ? 'true' : 'false'}
                            className={`msg-bubble relative z-[1] flex flex-col break-words ${isSticker || isImage || isVoice ? '' : 'px-2.5 py-1.5 md:px-2 md:py-[5px]'}`}
                            onPointerDown={press.onPointerDown} onPointerMove={press.onPointerMove}
                            onPointerUp={press.onPointerUp} onPointerCancel={press.onPointerCancel}
                            onContextMenu={e => { if (interactive) press.onContextMenu(e); }}
                            onClick={() => { press.wasLongPress(); }}
                            onDoubleClick={() => { if (interactive && canReply) reply(); }}
                            style={{
                                maxWidth: '100%',
                                padding: isSticker ? 0 : isImage ? '4px' : isVoice ? '10px 12px' : undefined,
                                borderRadius: radius,
                                background: isSticker ? 'transparent' : isDeleted ? 'rgba(255,255,255,0.04)' : isMe ? 'var(--bubble-mine)' : 'var(--bubble-them)',
                                border: isSticker || isMe ? 'none' : '1px solid var(--border)',
                                boxShadow: isSticker ? 'none' : menuOpen ? '0 18px 40px rgba(0,0,0,0.45)' : '0 1px 2px rgba(0,0,0,0.25)',
                                outline: isJump ? '2px solid var(--highlight)' : 'none',
                                outlineOffset: '2px',
                                opacity: isDeleted ? 0.6 : 1,
                                fontStyle: isDeleted ? 'italic' : 'normal',
                                transform: `translateX(${swipe.offset}px) scale(${menuOpen ? 1.04 : 1})`,
                                transition: swipe.offset !== 0 ? 'none'
                                    : swipe.settling ? 'transform 0.38s cubic-bezier(0.34,1.56,0.64,1), box-shadow 0.2s'
                                    : 'transform 0.2s ease-out, box-shadow 0.2s',
                            }}
                        >
                            {isDeleted ? (
                                <span className="text-[15px]" style={{ color: 'var(--text-3)' }}>{tMsg('deleted')}</span>
                            ) : (
                                <>
                                    {payload?.fwd && <ForwardBubble name={payload.fwd.name} isMe={isMe} />}
                                    {msg.replyTo && (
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
                                    {msg._undecryptable ? (
                                        <span className="text-[14px] italic" style={{ color: 'var(--text-3)' }}>
                                            {msg._decryptState === 'waiting' ? tMsg('waiting_for_key') : tMsg('cannot_decrypt')}
                                        </span>
                                    ) : payload?.t === 'sticker' ? (
                                        <StickerBubble id={payload.id} />
                                    ) : payload?.t === 'call' ? (
                                        <CallBubble call={payload} isMe={isMe} />
                                    ) : payload?.t === 'gif' ? (
                                        <GifBubble id={payload.id} />
                                    ) : msg.content && !isVoice ? (
                                        <span className="text-[17px] md:text-[16px] leading-[1.3]"
                                              style={{ color: isMe ? '#fff' : 'var(--text-1)', marginTop: hasFile && !isImage ? '6px' : isImage ? '4px' : 0 }}>
                                            {isSearchOpen && searchQuery.trim().length >= 2
                                                ? <HighlightText text={msg.content} query={searchQuery} />
                                                : msg.content}
                                            {/* Reserves room for the inline time on the last line (the visible copy is absolute). */}
                                            {isTextOnly && (
                                                <span data-meta-spacer aria-hidden="true" className="invisible inline-flex items-center gap-1.5 ml-2 align-baseline">
                                                    {metaItems}
                                                </span>
                                            )}
                                        </span>
                                    ) : null}
                                    {previewUrl && <LinkPreview url={previewUrl} isMe={isMe} />}
                                </>
                            )}

                            {/* ── Meta: inline at the end of the text, or its own row under media ── */}
                            {isTextOnly ? (
                                <div data-meta="inline" className="absolute right-2.5 bottom-1.5 md:right-2 md:bottom-[5px] flex items-center gap-1.5">
                                    {metaItems}
                                </div>
                            ) : (
                                <div className="flex items-center gap-1.5 self-end flex-wrap mt-0.5" style={{ marginRight: isImage ? '4px' : 0 }}>
                                    {metaItems}
                                </div>
                            )}
                        </div>
                    </div>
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
                    borderRadius: isMe ? `${RADIUS}px ${RADIUS}px ${TAIL}px ${RADIUS}px` : `${RADIUS}px ${RADIUS}px ${RADIUS}px ${TAIL}px`,
                }}
            />
        </div>
    );
}
