'use client';

import type { Ttl } from '@/src/lib/v4/payload';
import { RefObject, useState, useRef, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Send, Paperclip, Mic, Loader2, X, WifiOff, Calendar, Timer, Forward, ChevronLeft, ShieldOff, Mail, CheckCircle2 } from 'lucide-react';
import { VoiceRecorder }  from '@/src/components/chat/VoiceRecorder';
import { ScheduleModal }  from '@/src/components/chat/ScheduleModal';
import { MediaPicker }    from '@/src/components/chat/MediaPicker';
import { Message }        from '@/src/types/conversation.types';
import { Sticker } from '@/src/types/sticker.types';


interface Props {
    canPost:           boolean;
    inputValue:        string;
    replyTo:           Message | null;
    /** Shown instead of the input when this chat cannot be sent to (e.g. the peer has no device yet). */
    /** Blocks sending (e.g. the peer has no devices): shown instead of the input. */
    notice?:           string | null;
    /** The last send failed: shown above the input, which keeps the typed text. */
    sendError?:        string | null;
    /** Attachments, voice, GIF/stickers and self-destruct (all inside the v4/p2 payload since plan 5b). */
    richContent?:      boolean;
    typingUsers:       { userId: number; nickname: string }[];
    showVoice?:        boolean;
    uploadProgress?:   number | null;
    uploadError?:      string | null;
    isOnline:          boolean;
    socketConnected:   boolean;
    offlineQueueCount: number;
    fileInputRef?:     RefObject<HTMLInputElement | null>;
    inputRef?:         RefObject<HTMLTextAreaElement | null>;
    onInputChange:     (v: string) => void;
    onSubmit:          (e: React.FormEvent, scheduledAt?: Date | null, ttl?: Ttl | null) => void;
    onFileSelect?:     (file: File, ttl?: Ttl) => void;
    onSendVoice?:      (blob: Blob, wf: number[], dur: number, mime: string, ttl?: Ttl) => Promise<void>;
    onCancelUpload?:   () => void;
    onClearError?:     () => void;
    onSetReplyTo:      (msg: Message | null) => void;
    onSetShowVoice?:   (v: boolean) => void;
    notifyTyping:      () => void;
    onSendGif?:        (gifId: string, ttl?: Ttl) => void;
    onSendSticker?:    (sticker: Sticker, ttl?: Ttl) => void;
}

export function ChatInput({
                              canPost, notice = null, sendError = null, richContent = false, inputValue, replyTo,
                              typingUsers, showVoice = false,
                              uploadProgress = null, uploadError = null, isOnline, socketConnected, offlineQueueCount,
                              fileInputRef, inputRef, onInputChange, onSubmit, onFileSelect, onSendVoice, onCancelUpload,
                              onClearError, onSetReplyTo, onSetShowVoice, notifyTyping,
                              onSendGif, onSendSticker,
                          }: Readonly<Props>) {
    const t = useTranslations('input');
    const tMsg = useTranslations('message');
    const [showScheduleModal,    setShowScheduleModal]    = useState(false);
    const [showDestructPicker,   setShowDestructPicker]   = useState(false);
    const [showGifPicker,        setShowGifPicker]        = useState(false);
    const [destructAfterSeconds, setDestructAfterSeconds] = useState<Ttl | null>(null);
    const ttl = destructAfterSeconds ?? undefined;
    const [focused,              setFocused]              = useState(false);
    // Mobile long-press menu
    const [showMobileMenu, setShowMobileMenu] = useState(false);
    const [mobilePage,     setMobilePage]     = useState<'main' | 'destruct'>('main');
    const longPressRef   = useRef<ReturnType<typeof setTimeout> | null>(null);
    const didLongPress   = useRef(false);
    const justSentRef    = useRef(false);

    const fireSubmit = (scheduledAt?: Date | null) => {
        onSubmit({ preventDefault: () => {} } as React.FormEvent, scheduledAt ?? null, destructAfterSeconds);
    };

    // Auto-resize textarea to fit content
    useEffect(() => {
        const el = inputRef?.current;
        if (!el) return;
        // Resizing a DOM node through a forwarded ref inside an effect is the intended
        // use of refs; the compiler cannot tell it apart from mutating a prop.
        // eslint-disable-next-line react-hooks/immutability
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, [inputValue, inputRef]);

    const handleSend = (e: React.SyntheticEvent) => {
        e.preventDefault();
        fireSubmit(null);
    };

    const handleScheduleConfirm = (scheduledAt: Date) => {
        setShowScheduleModal(false);
        onSubmit({ preventDefault: () => {} } as React.FormEvent, scheduledAt, destructAfterSeconds);
    };

    // ── Long-press on send button (mobile) ──────────────────────────────────
    const onSendPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
        // Only intercept left-button / touch
        if (e.button !== undefined && e.button !== 0) return;
        didLongPress.current = false;
        longPressRef.current = setTimeout(() => {
            didLongPress.current = true;
            navigator.vibrate?.(25);
            setMobilePage('main');
            setShowMobileMenu(true);
        }, 500);
    };

    const onSendPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        if (longPressRef.current) clearTimeout(longPressRef.current);
        if (!didLongPress.current && canSend) {
            justSentRef.current = true;
            setTimeout(() => { justSentRef.current = false; }, 400);
            fireSubmit(null);
        }
    };

    const onSendPointerCancel = () => {
        if (longPressRef.current) clearTimeout(longPressRef.current);
    };

    // The values are exactly payload.ts TTLS: the server rejects anything else.
    const DESTRUCT_OPTIONS: Array<{ label: string; value: Ttl | null }> = [
        { label: 'Off',    value: null },
        { label: '30 sec', value: 30 },
        { label: '5 min',  value: 300 },
        { label: '1 hr',   value: 3600 },
        { label: '24 hr',  value: 86400 },
        { label: '7 days', value: 604800 },
    ];
    const destructLabel = destructAfterSeconds
        ? DESTRUCT_OPTIONS.find(o => o.value === destructAfterSeconds)?.label
        : null;

    const hasText  = inputValue.trim().length > 0;
    const canSend  = hasText;
    const isOffline = !isOnline || !socketConnected;

    return (
        <div className="shrink-0 relative"
             style={{ background: 'var(--bg-surface)', borderTop: '1px solid var(--border)' }}>

            {/* ── Offline banner ── */}
            {isOffline && (
                <div className="flex items-center gap-2.5 px-5 py-2 slide-up"
                     style={{ background: 'rgba(251,191,36,0.07)', borderBottom: '1px solid rgba(251,191,36,0.12)' }}>
                    <WifiOff size={12} className="text-amber-400 shrink-0" />
                    <span className="text-[11px]" style={{ color: 'rgba(251,191,36,0.8)' }}>
                        {t('offline_banner')}
                        {offlineQueueCount > 0 && ` (${offlineQueueCount})`}
                    </span>
                </div>
            )}

            {/* ── Typing indicator ── */}
            {typingUsers.length > 0 && (
                <div className="flex items-center gap-2.5 px-5 py-2 slide-up"
                     style={{ borderBottom: '1px solid var(--border)' }}>
                    <div className="flex items-center gap-0.5">
                        {[0, 1, 2].map(i => (
                            <span key={i} className="typing-dot w-1 h-1 rounded-full"
                                  style={{ background: 'var(--accent)', display: 'inline-block' }} />
                        ))}
                    </div>
                    <span className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                        {typingUsers.map(u => u.nickname).join(', ')}
                        {' '}{typingUsers.length === 1 ? t('typing_one') : t('typing_many')}
                    </span>
                </div>
            )}

            {/* ── Upload progress ── */}
            {uploadProgress != null && (
                <div className="px-5 py-2.5 flex items-center gap-3 slide-up"
                     style={{ borderBottom: '1px solid var(--border)' }}>
                    <div className="flex-1 h-0.5 rounded-full overflow-hidden"
                         style={{ background: 'rgba(255,255,255,0.06)' }}>
                        <div className="h-full rounded-full transition-all duration-300"
                             style={{ width: `${uploadProgress}%`, background: 'var(--accent)' }} />
                    </div>
                    <span className="text-[10px] font-mono w-8 text-right shrink-0"
                          style={{ color: 'var(--text-3)' }}>
                        {uploadProgress}%
                    </span>
                    <button onClick={onCancelUpload} className="cursor-pointer transition-colors duration-150"
                            style={{ color: 'var(--text-3)' }}
                            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = 'var(--red)'}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = 'var(--text-3)'}>
                        <X size={13} />
                    </button>
                </div>
            )}

            {/* ── Upload error ── */}
            {sendError && !notice && (
                <div className="px-5 py-2 slide-up"
                     style={{ background: 'rgba(255,77,106,0.07)', borderBottom: '1px solid rgba(255,77,106,0.12)' }}>
                    <span className="text-[11px]" style={{ color: 'var(--red)' }}>{sendError}</span>
                </div>
            )}

            {uploadError && (
                <div className="flex items-center justify-between px-5 py-2 slide-up"
                     style={{ background: 'rgba(255,77,106,0.07)', borderBottom: '1px solid rgba(255,77,106,0.12)' }}>
                    <span className="text-[11px]" style={{ color: 'var(--red)' }}>{uploadError}</span>
                    <button onClick={onClearError} className="cursor-pointer" style={{ color: 'var(--red)' }}>
                        <X size={13} />
                    </button>
                </div>
            )}

            {/* ── Reply / Pending Forward / Destruct banners ── */}
            {(replyTo || destructLabel) && (
                <div className="px-5 py-2 flex flex-col gap-1.5 slide-up"
                     style={{ borderBottom: '1px solid var(--border)' }}>

                    {replyTo && (
                        <div className="flex items-center gap-2.5">
                            <div className="w-0.5 h-7 rounded-full shrink-0" style={{ background: 'var(--accent)' }} />
                            <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-medium" style={{ color: 'var(--accent-bright)' }}>
                                    {replyTo.sender?.nickname ?? 'Користувач'}
                                </p>
                                <p className="text-[11px] truncate" style={{ color: 'var(--text-3)' }}>
                                    {replyTo.deletedAt ? tMsg('deleted') : replyTo.content || tMsg('file')}
                                </p>
                            </div>
                            <button onClick={() => onSetReplyTo(null)}
                                    className="cursor-pointer ml-auto shrink-0 transition-colors duration-150"
                                    style={{ color: 'var(--text-3)' }}
                                    onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = 'var(--text-2)'}
                                    onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = 'var(--text-3)'}>
                                <X size={14} />
                            </button>
                        </div>
                    )}

                    {destructLabel && (
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg self-end shrink-0"
                             style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.14)' }}>
                            <Timer size={11} className="text-amber-400" />
                            <span className="text-[11px] text-amber-400">{destructLabel}</span>
                            <button onClick={() => setDestructAfterSeconds(null)}
                                    className="cursor-pointer text-amber-400/60 hover:text-amber-400 transition-colors ml-0.5">
                                <X size={11} />
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* ── Input row ── */}
            {notice ? (
                <div className="px-5 py-4 flex items-center justify-center gap-2 text-center slide-up"
                     style={{ color: 'var(--text-3)' }}>
                    <ShieldOff size={14} className="text-amber-400 shrink-0" />
                    <span className="text-[12px]">{notice}</span>
                </div>
            ) : showVoice && onSendVoice ? (
                <VoiceRecorder onSend={(b, w, d, m) => onSendVoice(b, w, d, m, ttl)} onCancel={() => onSetShowVoice?.(false)} />
            ) : canPost ? (
                <form onSubmit={handleSend} className="px-3 pt-2 pb-3 md:px-4 md:pt-3 md:pb-4">
                    {richContent && fileInputRef && onFileSelect && (<>
                    {/* Hidden file input */}
                    <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        onChange={e => {
                            const f = e.target.files?.[0];
                            if (f) onFileSelect(f, ttl);
                            e.target.value = '';
                        }}
                    />
                    </>)}

                    <div
                        className="flex items-end gap-2 rounded-[18px] px-2 transition-all duration-200"
                        style={{
                            background: 'rgba(255,255,255,0.035)',
                            border: focused ? '1px solid var(--border-accent)' : '1px solid rgba(255,255,255,0.08)',
                        }}
                    >

                    {/* Attachment button */}
                    {richContent && fileInputRef && <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploadProgress != null}
                        className="w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition-all duration-150 shrink-0 disabled:opacity-40 my-2 ml-1"
                        style={{ color: 'var(--text-3)' }}
                        onMouseEnter={e => {
                            (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.05)';
                            (e.currentTarget as HTMLElement).style.color = 'var(--text-2)';
                        }}
                        onMouseLeave={e => {
                            (e.currentTarget as HTMLElement).style.background = 'transparent';
                            (e.currentTarget as HTMLElement).style.color = 'var(--text-3)';
                        }}
                    >
                        {uploadProgress != null
                            ? <Loader2 size={16} className="animate-spin" style={{ color: 'var(--accent)' }} />
                            : <Paperclip size={16} />
                        }
                    </button>}

                    {/* Text input + desktop-only inline tools */}
                    <div
                        className="flex-1 flex items-end px-1 gap-1"
                        style={{ minHeight: '44px' }}
                    >
                        <textarea
                            ref={inputRef}
                            value={inputValue}
                            rows={1}
                            onChange={e => { onInputChange(e.target.value); notifyTyping(); }}
                            onFocus={() => setFocused(true)}
                            onBlur={() => setFocused(false)}
                            onKeyDown={e => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSend(e);
                                }
                            }}
                            placeholder={t('placeholder')}
                            className="flex-1 bg-transparent outline-none py-3 min-w-0 resize-none"
                            style={{
                                color: 'var(--text-1)', caretColor: 'var(--accent)', fontSize: '14px',
                                maxHeight: '160px', overflowY: 'auto', lineHeight: '1.5',
                            }}
                        />

                        {/* ── Media picker (GIF + Stickers) ── */}
                        {richContent && (onSendGif || onSendSticker) && (
                            <div className="relative flex shrink-0 mb-2">
                                <button
                                    type="button"
                                    onClick={() => { setShowGifPicker(v => !v); setShowDestructPicker(false); }}
                                    className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-all duration-150 shrink-0"
                                    title="GIF & Stickers"
                                    style={{
                                        color: showGifPicker ? 'var(--accent-bright)' : 'var(--text-3)',
                                        background: showGifPicker ? 'var(--accent-dim)' : 'transparent',
                                    }}
                                    onMouseEnter={e => {
                                        if (!showGifPicker) {
                                            (e.currentTarget as HTMLElement).style.color = 'var(--text-2)';
                                            (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.04)';
                                        }
                                    }}
                                    onMouseLeave={e => {
                                        if (!showGifPicker) {
                                            (e.currentTarget as HTMLElement).style.color = 'var(--text-3)';
                                            (e.currentTarget as HTMLElement).style.background = 'transparent';
                                        }
                                    }}
                                >
                                    <span className="text-[10px] font-bold leading-none tracking-tighter">GIF</span>
                                </button>

                                {showGifPicker && (
                                    <MediaPicker
                                        onSelectGif={id => { onSendGif?.(id, ttl); setShowGifPicker(false); }}
                                        onSelectSticker={(sticker) => { onSendSticker?.(sticker, ttl); setShowGifPicker(false); }}
                                        onClose={() => setShowGifPicker(false)}
                                    />
                                )}
                            </div>
                        )}

                        {/* ── Desktop-only: Schedule + Self-destruct ── */}
                        <button
                            type="button"
                            onClick={() => setShowScheduleModal(true)}
                            className="hidden md:flex w-7 h-7 mb-2 rounded-lg items-center justify-center cursor-pointer transition-all duration-150 shrink-0"
                            style={{ color: 'var(--text-3)' }}
                            title={t('schedule')}
                            onMouseEnter={e => {
                                (e.currentTarget as HTMLElement).style.color = 'var(--text-2)';
                                (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.04)';
                            }}
                            onMouseLeave={e => {
                                (e.currentTarget as HTMLElement).style.color = 'var(--text-3)';
                                (e.currentTarget as HTMLElement).style.background = 'transparent';
                            }}
                        >
                            <Calendar size={14} />
                        </button>

                        {richContent && <div className="hidden md:block relative mb-2">
                            <button
                                type="button"
                                onClick={() => setShowDestructPicker(v => !v)}
                                className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-all duration-150 shrink-0"
                                title={t('self_destruct')}
                                style={{
                                    color: destructAfterSeconds ? 'var(--amber)' : 'var(--text-3)',
                                    background: destructAfterSeconds ? 'rgba(251,191,36,0.08)' : 'transparent',
                                }}
                                onMouseEnter={e => {
                                    if (!destructAfterSeconds) {
                                        (e.currentTarget as HTMLElement).style.color = 'var(--text-2)';
                                        (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.04)';
                                    }
                                }}
                                onMouseLeave={e => {
                                    if (!destructAfterSeconds) {
                                        (e.currentTarget as HTMLElement).style.color = 'var(--text-3)';
                                        (e.currentTarget as HTMLElement).style.background = 'transparent';
                                    }
                                }}
                            >
                                <Timer size={14} />
                            </button>

                            {showDestructPicker && (
                                <div className="absolute bottom-full right-0 mb-2 py-1.5 rounded-xl shadow-2xl modal-enter z-50 min-w-[160px]"
                                     style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-md)' }}>
                                    <p className="px-3 py-1.5 text-[9px] font-semibold uppercase tracking-widest"
                                       style={{ color: 'var(--text-3)' }}>
                                        {t('self_destruct')}
                                    </p>
                                    {DESTRUCT_OPTIONS.map(opt => (
                                        <button
                                            key={String(opt.value)}
                                            type="button"
                                            onClick={() => { setDestructAfterSeconds(opt.value); setShowDestructPicker(false); }}
                                            className="w-full text-left px-3 py-2 text-[12px] transition-colors duration-100 cursor-pointer"
                                            style={{
                                                color: destructAfterSeconds === opt.value ? 'var(--accent-bright)' : 'var(--text-2)',
                                                background: destructAfterSeconds === opt.value ? 'var(--accent-dim)' : 'transparent',
                                            }}
                                            onMouseEnter={e => {
                                                if (destructAfterSeconds !== opt.value)
                                                    (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)';
                                            }}
                                            onMouseLeave={e => {
                                                if (destructAfterSeconds !== opt.value)
                                                    (e.currentTarget as HTMLElement).style.background = 'transparent';
                                            }}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>}
                    </div>

                    {/* ── Send / Mic / Long-press menu ── */}
                    <div className="relative shrink-0 my-2 mr-1">
                        {/* Mobile long-press popup */}
                        {showMobileMenu && (
                            <>
                                {/* Backdrop */}
                                <div
                                    className="fixed inset-0 z-40"
                                    onClick={() => setShowMobileMenu(false)}
                                />
                                {/* Menu panel */}
                                <div
                                    className="absolute bottom-full right-0 mb-2 rounded-2xl shadow-2xl modal-enter z-50 overflow-hidden"
                                    style={{
                                        background: 'var(--bg-elevated)',
                                        border: '1px solid var(--border-md)',
                                        minWidth: '210px',
                                    }}
                                >
                                    {mobilePage === 'main' ? (
                                        <>
                                            <div className="px-4 py-2.5"
                                                 style={{ borderBottom: '1px solid var(--border)' }}>
                                                <p className="text-[10px] font-semibold uppercase tracking-wider"
                                                   style={{ color: 'var(--text-3)' }}>
                                                    {t('send_as')}
                                                </p>
                                            </div>

                                            {/* Send now */}
                                            <button
                                                type="button"
                                                className="flex items-center gap-3 w-full px-4 py-3.5 text-[13px] cursor-pointer transition-colors duration-100"
                                                style={{ color: 'var(--text-1)' }}
                                                onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'}
                                                onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                                                onClick={() => { setShowMobileMenu(false); fireSubmit(null); }}
                                            >
                                                <Send size={15} style={{ color: 'var(--accent)' }} />
                                                {t('send_now')}
                                            </button>

                                            {/* Schedule */}
                                            <button
                                                type="button"
                                                className="flex items-center gap-3 w-full px-4 py-3.5 text-[13px] cursor-pointer transition-colors duration-100"
                                                style={{ color: 'var(--text-1)' }}
                                                onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'}
                                                onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                                                onClick={() => { setShowMobileMenu(false); setShowScheduleModal(true); }}
                                            >
                                                <Calendar size={15} style={{ color: 'var(--text-2)' }} />
                                                {t('schedule')}
                                            </button>

                                            {/* Self-destruct */}
                                            {richContent && <button
                                                type="button"
                                                className="flex items-center gap-3 w-full px-4 py-3.5 text-[13px] cursor-pointer transition-colors duration-100"
                                                style={{ color: 'var(--text-1)', borderTop: '1px solid var(--border)' }}
                                                onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'}
                                                onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                                                onClick={() => setMobilePage('destruct')}
                                            >
                                                <Timer size={15} style={{ color: destructAfterSeconds ? 'var(--amber)' : 'var(--text-2)' }} />
                                                <span className="flex-1 text-left">{t('self_destruct')}</span>
                                                {destructAfterSeconds && (
                                                    <span className="text-[11px]" style={{ color: 'var(--amber)' }}>
                                                        {destructLabel}
                                                    </span>
                                                )}
                                                <ChevronLeft size={13} style={{ color: 'var(--text-3)', transform: 'rotate(180deg)' }} />
                                            </button>}
                                        </>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                className="flex items-center gap-2 w-full px-4 py-2.5 cursor-pointer transition-colors duration-100"
                                                style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-2)' }}
                                                onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'}
                                                onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                                                onClick={() => setMobilePage('main')}
                                            >
                                                <ChevronLeft size={14} />
                                                <span className="text-[10px] font-semibold uppercase tracking-wider"
                                                      style={{ color: 'var(--text-3)' }}>
                                                    {t('self_destruct')}
                                                </span>
                                            </button>
                                            {DESTRUCT_OPTIONS.map(opt => (
                                                <button
                                                    key={String(opt.value)}
                                                    type="button"
                                                    className="flex items-center gap-3 w-full px-4 py-3 text-[13px] cursor-pointer transition-colors duration-100"
                                                    style={{
                                                        color: destructAfterSeconds === opt.value ? 'var(--accent-bright)' : 'var(--text-2)',
                                                        background: destructAfterSeconds === opt.value ? 'var(--accent-dim)' : 'transparent',
                                                    }}
                                                    onMouseEnter={e => {
                                                        if (destructAfterSeconds !== opt.value)
                                                            (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)';
                                                    }}
                                                    onMouseLeave={e => {
                                                        if (destructAfterSeconds !== opt.value)
                                                            (e.currentTarget as HTMLElement).style.background = 'transparent';
                                                    }}
                                                    onClick={() => {
                                                        setDestructAfterSeconds(opt.value);
                                                        setShowMobileMenu(false);
                                                        setMobilePage('main');
                                                    }}
                                                >
                                                    {destructAfterSeconds === opt.value
                                                        ? <span className="w-3 text-center" style={{ color: 'var(--accent-bright)' }}>✓</span>
                                                        : <span className="w-3" />
                                                    }
                                                    {opt.label}
                                                </button>
                                            ))}
                                        </>
                                    )}
                                </div>
                            </>
                        )}

                        {/* Send button */}
                        {canSend ? (
                            <button
                                type="button"
                                onPointerDown={onSendPointerDown}
                                onPointerUp={onSendPointerUp}
                                onPointerCancel={onSendPointerCancel}
                                onPointerLeave={onSendPointerCancel}
                                disabled={!canSend}
                                className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-all duration-150 active:scale-95 disabled:opacity-40 select-none"
                                style={{ background: 'var(--accent)', touchAction: 'none' }}
                                onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = '#9060ff'}
                                onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'var(--accent)'}
                            >
                                <Send size={15} className="text-white ml-0.5" />
                            </button>
                        ) : richContent && onSetShowVoice ? (
                            <button
                                type="button"
                                onClick={() => { if (!justSentRef.current) onSetShowVoice(true); }}
                                disabled={uploadProgress != null}
                                className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-all duration-150 shrink-0 disabled:opacity-40"
                                style={{
                                    background: 'rgba(255,255,255,0.04)',
                                    border: '1px solid var(--border)',
                                    color: 'var(--text-3)',
                                }}
                                onMouseEnter={e => {
                                    (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.07)';
                                    (e.currentTarget as HTMLElement).style.color = 'var(--text-2)';
                                }}
                                onMouseLeave={e => {
                                    (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.04)';
                                    (e.currentTarget as HTMLElement).style.color = 'var(--text-3)';
                                }}
                            >
                                <Mic size={16} />
                            </button>
                        ) : (
                            <button type="button" disabled
                                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 opacity-40"
                                    style={{ background: 'var(--accent)' }}>
                                <Send size={15} className="text-white ml-0.5" />
                            </button>
                        )}
                    </div>
                    </div>{/* /input-container */}
                </form>
            ) : (
                <div className="px-5 py-4 text-center text-[13px]" style={{ color: 'var(--text-3)' }}>
                    {t('channel_readonly')}
                </div>
            )}

            {showScheduleModal && (
                <ScheduleModal
                    onConfirm={handleScheduleConfirm}
                    onClose={() => setShowScheduleModal(false)}
                />
            )}
        </div>
    );
}
