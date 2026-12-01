'use client';

import { useTranslations } from 'next-intl';
import { useState, useEffect, useCallback } from 'react';
import {
    Users, Hash, Search, LayoutGrid, Phone, Video, Lock,
    Pin, ChevronUp, ChevronLeft, Info, MoreHorizontal,
} from 'lucide-react';
import { Avatar }       from '@/src/components/chat/Avatar';
import { Conversation } from '@/src/types/conversation.types';
import { User }         from '@/src/types/auth.types';
import api              from '@/src/lib/axios';
import { previewFor } from '@/src/lib/v4/previews';
import { loadLatestPayload } from '@/src/lib/cryptoDb';
import { formatLastSeen } from '@/src/lib/chatFormatters';

interface PinnedMessageData {
    messageId: number;
    message: {
        id:      number;
        content: string;
        fileUrl?: string | null;
        sender:  { id: number; nickname: string };
    };
    pinnedBy: { id: number; nickname: string };
}

interface Props {
    conversation:   Conversation;
    currentUser:    User | null;
    isSearchOpen:   boolean;
    showMedia:      boolean;
    onToggleSearch: () => void;
    onToggleMedia:  () => void;
    onStartCall?:   (convId: number, targetUserId: number, type: 'audio' | 'video') => void;
    onJumpToMessage?: (messageId: number) => void;
    onBack?: () => void;
    /** Unread messages in the other chats: shown on the back button (mobile), like Telegram. */
    unreadOthers?: number;

    onOpenProfile?: () => void;
}

export function ChatHeader({
                               conversation, currentUser,
                               isSearchOpen, showMedia,
                               onToggleSearch, onToggleMedia, onStartCall,
                               onJumpToMessage, onBack, onOpenProfile, unreadOthers = 0,
                           }: Readonly<Props>) {
    const t = useTranslations('chatHeader');
    const unreadBadge = unreadOthers > 0 ? (unreadOthers > 99 ? '99+' : String(unreadOthers)) : null;
    const currentUserId = currentUser?.id;
    const isGroup   = conversation.type === 'GROUP';
    const isChannel = conversation.type === 'CHANNEL';
    const isSelf    = conversation.type === 'DIRECT' && conversation.members.every(m => m.userId === currentUserId);
    const otherMember = conversation.type === 'DIRECT'
        ? conversation.members.find(m => m.userId !== currentUserId)
        : null;

    const memberCountLabel = t(isGroup ? 'members' : 'subscribers', { count: conversation.members.length });

    // Multi-pin state
    const [pinnedMessages, setPinnedMessages] = useState<PinnedMessageData[]>([]);
    const [pinnedIndex,    setPinnedIndex]    = useState(0);
    const [loadingPinned,  setLoadingPinned]  = useState(false);

    const fetchPinnedMessages = useCallback(async () => {
        setLoadingPinned(true);
        try {
            const res = await api.get<PinnedMessageData[]>(`/conversations/${conversation.id}/pinned-messages`);
            // The server returns stored content: ciphertext for direct chats and groups. Show only
            // channel text or what this device has decrypted before (M2 plan 5a).
            const shown = await Promise.all(res.data.map(async (p) => ({
                ...p,
                message: { ...p.message, content: await previewFor({ id: p.message.id, content: p.message.content, senderId: p.message.sender.id }, conversation.type, conversation.id, loadLatestPayload) ?? '' },
            })));
            setPinnedMessages(shown);
            setPinnedIndex(0);
        } catch {
            // silently ignore
        } finally {
            setLoadingPinned(false);
        }
    }, [conversation.id, conversation.type]);

    useEffect(() => {
        fetchPinnedMessages();
    }, [fetchPinnedMessages]);

    const cyclePinned = () => {
        if (pinnedMessages.length === 0) return;
        const nextIdx = (pinnedIndex + 1) % pinnedMessages.length;
        setPinnedIndex(nextIdx);
        const msg = pinnedMessages[nextIdx];
        if (msg && onJumpToMessage) onJumpToMessage(msg.message.id);
    };

    const jumpToCurrent = () => {
        const msg = pinnedMessages[pinnedIndex];
        if (msg && onJumpToMessage) onJumpToMessage(msg.message.id);
    };

    const [showMoreMenu, setShowMoreMenu] = useState(false);

    const currentPinned = pinnedMessages[pinnedIndex] ?? null;
    const hasPinned     = pinnedMessages.length > 0;

    const pinnedPreview = currentPinned
        ? (currentPinned.message.fileUrl ? '📎' : currentPinned.message.content || '🔒')
        : null;

    return (
        <div className="shrink-0 relative z-20 px-2 md:px-0 pt-2 flex flex-col gap-1.5">
            {/* ── Header pill: back (with unread elsewhere), avatar, name + status, actions ── */}
            <header className="glass mx-auto w-full md:max-w-[704px] h-[52px] md:h-12 rounded-full flex items-center gap-1 pl-1.5 pr-2 md:pl-1">
                {onBack && (
                    <button onClick={onBack} aria-label={t('back')}
                            className="md:hidden h-10 min-w-10 px-1 rounded-full flex items-center justify-center gap-0.5 shrink-0 cursor-pointer hover:bg-white/5"
                            style={{ color: 'var(--text-1)' }}>
                        <ChevronLeft size={24} aria-hidden="true" />
                        {unreadBadge && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full star-fill text-white text-[11px] font-bold flex items-center justify-center">
                                {unreadBadge}
                            </span>
                        )}
                    </button>
                )}

                <button onClick={onOpenProfile} aria-label={t('open_profile')}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-full px-1.5 py-1 cursor-pointer hover:bg-white/5">
                    {conversation.avatarUrl || conversation.type === 'DIRECT' ? (
                        <div className="relative shrink-0">
                            <Avatar user={{ nickname: conversation.name ?? '?', avatarUrl: conversation.avatarUrl }} size="md" className="w-10 h-10" />
                            {conversation.type === 'DIRECT' && !isSelf && conversation.isOnline && (
                                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full border-2"
                                      style={{ background: 'var(--green)', borderColor: 'var(--bg-surface)' }} />
                            )}
                        </div>
                    ) : (
                        <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: 'rgba(255,255,255,0.08)' }}>
                            {isGroup ? <Users size={17} style={{ color: 'var(--highlight)' }} /> : <Hash size={17} style={{ color: 'var(--highlight)' }} />}
                        </div>
                    )}
                    <div className="min-w-0">
                        <h2 className="text-[16px] font-semibold truncate leading-tight" style={{ color: 'var(--text-1)' }}>
                            {isSelf ? t('saved') : (conversation.name ?? t('untitled'))}
                        </h2>
                        <p className="text-[12px] md:text-[14px] leading-tight mt-0.5 truncate"
                           style={{ color: conversation.type === 'DIRECT' && conversation.isOnline && !isSelf ? 'var(--highlight)' : 'var(--text-3)' }}>
                            {conversation.type === 'DIRECT'
                                ? isSelf ? t('saved_sub')
                                    : conversation.isOnline ? t('online') : formatLastSeen(otherMember?.user?.lastSeen)
                                : memberCountLabel}
                        </p>
                    </div>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                    {conversation.type === 'DIRECT' && !isSelf && onStartCall && otherMember && (
                        <>
                            <HeaderButton onClick={() => onStartCall(conversation.id, otherMember.userId, 'audio')} title={t('audio_call')}>
                                <Phone size={18} />
                            </HeaderButton>
                            <HeaderButton onClick={() => onStartCall(conversation.id, otherMember.userId, 'video')} title={t('video_call')}>
                                <Video size={18} />
                            </HeaderButton>
                        </>
                    )}
                    <HeaderButton onClick={onToggleSearch} active={isSearchOpen} title={t('search')}>
                        <Search size={18} />
                    </HeaderButton>
                    <div className="relative">
                        <HeaderButton onClick={() => setShowMoreMenu(v => !v)} active={showMoreMenu || showMedia} title={t('more')}>
                            <MoreHorizontal size={18} />
                        </HeaderButton>
                        {showMoreMenu && (
                            <>
                                <div className="fixed inset-0 z-40" onClick={() => setShowMoreMenu(false)} />
                                <div className="glass absolute right-0 top-full mt-2 py-1.5 rounded-2xl z-50 min-w-[190px] modal-enter"
                                     style={{ background: 'var(--bg-elevated)' }}>
                                    <button onClick={() => { onToggleMedia(); setShowMoreMenu(false); }}
                                            className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] cursor-pointer hover:bg-white/5"
                                            style={{ color: showMedia ? 'var(--highlight)' : 'var(--text-1)' }}>
                                        <LayoutGrid size={17} style={{ color: 'var(--text-2)' }} />
                                        {t('media')}
                                    </button>
                                    {onOpenProfile && (
                                        <button onClick={() => { onOpenProfile(); setShowMoreMenu(false); }}
                                                className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] cursor-pointer hover:bg-white/5"
                                                style={{ color: 'var(--text-1)' }}>
                                            <Info size={17} style={{ color: 'var(--text-2)' }} />
                                            {t('profile')}
                                        </button>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </header>

            {/* ── Pinned message pill ── */}
            {hasPinned && currentPinned && (
                <div className="glass mx-auto w-full md:max-w-[704px] min-h-[44px] md:min-h-12 rounded-2xl md:rounded-3xl flex items-center gap-3 px-3 md:px-4 py-1.5 slide-up">
                    <div className="flex flex-col items-center gap-0.5 shrink-0">
                        <Pin size={13} style={{ color: 'var(--highlight)' }} />
                        {pinnedMessages.length > 1 && (
                            <div className="flex flex-col gap-0.5">
                                {pinnedMessages.map((_, i) => (
                                    <div key={i} className="w-0.5 rounded-full transition-all duration-200"
                                         style={{ height: i === pinnedIndex ? '8px' : '4px', background: 'var(--highlight)', opacity: i === pinnedIndex ? 1 : 0.35 }} />
                                ))}
                            </div>
                        )}
                    </div>
                    <button onClick={jumpToCurrent} className="flex-1 min-w-0 text-left cursor-pointer">
                        <p className="text-[12px] md:text-[14px] font-semibold leading-tight truncate" style={{ color: 'var(--highlight)' }}>
                            {pinnedMessages.length > 1
                                ? t('pinned_n', { n: pinnedMessages.length - pinnedIndex, total: pinnedMessages.length })
                                : t('pinned')}
                        </p>
                        <p className="text-[13px] md:text-[14px] truncate" style={{ color: 'var(--text-2)' }}>{pinnedPreview}</p>
                    </button>
                    {pinnedMessages.length > 1 && (
                        <button onClick={cyclePinned} title={t('next_pinned')} aria-label={t('next_pinned')}
                                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0 hover:bg-white/5"
                                style={{ color: 'var(--highlight)' }}>
                            <ChevronUp size={15} />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

// Icon button of the header pill
function HeaderButton({ children, onClick, active, title }: {
    children: React.ReactNode;
    onClick:  () => void;
    active?:  boolean;
    title?:   string;
}) {
    return (
        <button onClick={onClick} title={title} aria-label={title}
                className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors duration-150 hover:bg-white/5"
                style={{ color: active ? 'var(--highlight)' : 'var(--text-2)', background: active ? 'rgba(255,255,255,0.08)' : undefined }}>
            {children}
        </button>
    );
}
