'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Search, X, Send } from 'lucide-react';
import { Avatar } from './Avatar';
import { Conversation } from '@/src/types/conversation.types';
import { forwardTargets } from '@/src/lib/forwardTargets';

interface Props {
    conversations: Conversation[];
    currentUserId?: number;
    onForward: (targetConvId: number) => void;
    onClose: () => void;
    /** Ask before forwarding into this chat (E2E content into a public channel, plan 5b §7). */
    needsConfirm?: (target: Conversation) => boolean;
}

export function ForwardModal({ conversations, currentUserId, onForward, onClose, needsConfirm }: Props) {
    const [q, setQ] = useState('');
    const [confirmFor, setConfirmFor] = useState<Conversation | null>(null);
    const t = useTranslations('chat');
    const pick = (conv: Conversation) => {
        if (needsConfirm?.(conv)) { setConfirmFor(conv); return; }
        onForward(conv.id); onClose();
    };

    const filtered = forwardTargets(conversations ?? [], currentUserId, t('saved_messages'), q);

    return (
        /* Backdrop */
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center backdrop-enter"
            style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(8px)' }}
            onClick={e => { if (e.target === e.currentTarget) onClose(); }}
        >
            {/* Sheet */}
            <div
                className="w-full sm:max-w-sm flex flex-col overflow-hidden modal-enter"
                style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-md)',
                    borderRadius: '20px 20px 20px 20px',
                    boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
                    maxHeight: '80vh',
                }}
            >
                {/* Header */}
                <div
                    className="flex items-center justify-between px-5 py-4 shrink-0"
                    style={{ borderBottom: '1px solid var(--border)' }}
                >
                    <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                        Forward to…
                    </h3>
                    <button
                        onClick={onClose}
                        className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-all duration-150"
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
                        <X size={14} />
                    </button>
                </div>

                {/* Search */}
                <div className="px-4 py-3 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
                    <div className="relative flex items-center">
                        <Search size={13} className="absolute left-3 pointer-events-none" style={{ color: 'var(--text-3)' }} />
                        <input
                            autoFocus
                            value={q}
                            onChange={e => setQ(e.target.value)}
                            placeholder="Search chats…"
                            className="w-full pl-8 pr-4 py-2 text-[13px] outline-none"
                            style={{
                                background: 'rgba(255,255,255,0.04)',
                                border: '1px solid var(--border)',
                                borderRadius: 'var(--radius-sm)',
                                color: 'var(--text-1)',
                                caretColor: 'var(--accent)',
                            }}
                            onFocus={e => (e.currentTarget.style.borderColor = 'var(--border-accent)')}
                            onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
                        />
                    </div>
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto chat-scroll py-1.5">
                    {confirmFor ? (
                        <div className="px-5 py-4 flex flex-col gap-3" role="alertdialog" aria-label={t('forward_public_title')}>
                            <p className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>{t('forward_public_title')}</p>
                            <p className="text-[13px]" style={{ color: 'var(--text-2)' }}>{t('forward_public_body')}</p>
                            <div className="flex gap-2 justify-end">
                                <button type="button" onClick={() => setConfirmFor(null)}
                                        className="px-3 py-1.5 rounded-lg text-[12px] cursor-pointer" style={{ color: 'var(--text-2)', border: '1px solid var(--border)' }}>
                                    {t('forward_cancel')}
                                </button>
                                <button type="button" onClick={() => { onForward(confirmFor.id); onClose(); }}
                                        className="px-3 py-1.5 rounded-lg text-[12px] font-semibold text-white cursor-pointer" style={{ background: 'var(--accent)' }}>
                                    {t('forward_public_confirm')}
                                </button>
                            </div>
                        </div>
                    ) : filtered.length === 0 ? (
                        <p
                            className="text-center text-[12px] py-8"
                            style={{ color: 'var(--text-3)' }}
                        >
                            Nothing found
                        </p>
                    ) : (
                        filtered.map(({ conv, label }) => (
                            <button
                                key={conv.id}
                                onClick={() => pick(conv)}
                                className="w-full flex items-center gap-3 px-4 py-2.5 transition-all duration-100 cursor-pointer"
                                style={{ color: 'inherit' }}
                                onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'}
                                onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
                            >
                                <Avatar
                                    user={{ nickname: label, avatarUrl: conv.avatarUrl }}
                                    size="md"
                                />
                                <p
                                    className="flex-1 text-left text-[13px] font-medium truncate"
                                    style={{ color: 'var(--text-1)' }}
                                >
                                    {label}
                                </p>
                                <Send size={13} style={{ color: 'var(--text-3)' }} />
                            </button>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
}