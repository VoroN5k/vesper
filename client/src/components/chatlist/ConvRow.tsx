'use client';

import { memo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { motion } from 'framer-motion';
import { Archive, Bookmark, Pin } from 'lucide-react';
import type { Conversation } from '@/src/types/conversation.types';
import { Avatar } from '@/src/components/chat/Avatar';
import { useLongPress, type PressPoint } from '@/src/hooks/useLongPress';
import { convPreview, formatListTime } from '@/src/lib/ui/convPreview';

interface ConvRowProps {
    conv: Conversation;
    isSelected: boolean;
    isSaved: boolean;
    onOpen: (conv: Conversation) => void;
    onMenu: (conv: Conversation, at: PressPoint) => void;
}

function ConvRowImpl({ conv, isSelected, isSaved, onOpen, onMenu }: ConvRowProps) {
    const t = useTranslations('chatList');
    const locale = useLocale();
    const press = useLongPress(p => onMenu(conv, p));
    const name = isSaved ? t('saved') : (conv.name ?? t('untitled'));
    const preview = convPreview(conv);
    const unread = conv.unreadCount > 0 ? (conv.unreadCount > 99 ? '99+' : String(conv.unreadCount)) : null;
    const previewText = preview.kind === 'text' ? preview.text : t(`preview.${preview.kind}`);

    return (
        <motion.button type="button"
                       whileTap={{ scale: 0.98 }}
                       aria-current={isSelected ? 'true' : undefined}
                       onClick={() => { if (!press.wasLongPress()) onOpen(conv); }}
                       onPointerDown={press.onPointerDown} onPointerMove={press.onPointerMove}
                       onPointerUp={press.onPointerUp} onPointerCancel={press.onPointerCancel}
                       onContextMenu={press.onContextMenu}
                       className="no-callout w-full flex items-center gap-3 md:gap-[9px] pl-3 pr-3 md:pl-[9px] md:mx-2 md:w-[calc(100%-16px)] md:h-[72px] md:rounded-xl text-left cursor-pointer transition-colors"
                       style={{
                           background: isSelected ? 'var(--bubble-mine)' : undefined,
                           opacity: conv.isArchived ? 0.75 : 1,
                       }}>
            <span className="relative shrink-0 py-1.5 md:py-0">
                {isSaved ? (
                    <span className="w-12 h-12 md:w-[54px] md:h-[54px] rounded-full flex items-center justify-center star-fill">
                        <Bookmark size={19} className="text-white" />
                    </span>
                ) : (
                    <Avatar user={{ nickname: conv.name ?? '?', avatarUrl: conv.avatarUrl }} size="lg" className="md:w-[54px] md:h-[54px]" />
                )}
                {conv.type === 'DIRECT' && !isSaved && conv.isOnline && (
                    <span data-testid="online" className="absolute bottom-1.5 right-0 w-3 h-3 rounded-full border-2"
                          style={{ background: 'var(--green)', borderColor: 'var(--bg-surface)' }} />
                )}
                {conv.isArchived && (
                    <span className="absolute bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center"
                          style={{ background: 'var(--bg-elevated)' }}>
                        <Archive size={10} style={{ color: 'var(--text-3)' }} />
                    </span>
                )}
            </span>

            <span className="min-w-0 flex-1 py-2 md:py-0 self-stretch flex flex-col justify-center border-b md:border-b-0"
                  style={{ borderColor: isSelected ? 'transparent' : 'var(--border)' }}>
                <span className="flex items-baseline justify-between gap-2">
                    <span className="flex items-center gap-1 min-w-0">
                        <span className="text-[16px] font-semibold truncate" style={{ color: 'var(--text-1)' }}>{name}</span>
                    </span>
                    {conv.lastMessage && (
                        <span className="text-[12px] md:text-[13px] shrink-0" style={{ color: isSelected ? 'rgba(255,255,255,0.8)' : 'var(--text-3)' }}>
                            {formatListTime(conv.lastMessage.createdAt, new Date(), locale)}
                        </span>
                    )}
                </span>
                <span className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[14px] md:text-[16px] truncate"
                          style={{ color: isSelected ? 'rgba(255,255,255,0.85)' : 'var(--text-2)' }}>
                        {previewText}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                        {conv.isPinned && !unread && <Pin size={13} style={{ color: 'var(--text-3)' }} aria-label={t('pinned')} />}
                        {unread && (
                            <span data-testid="unread"
                                  className="min-w-[20px] h-[20px] md:min-w-[22px] md:h-[22px] px-1.5 rounded-full star-fill text-white text-[11px] md:text-[13px] font-bold flex items-center justify-center">
                                {unread}
                            </span>
                        )}
                    </span>
                </span>
            </span>
        </motion.button>
    );
}

export const ConvRow = memo(ConvRowImpl);
