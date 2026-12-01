'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, MessageCircle, UserPlus } from 'lucide-react';
import type { UserSearchResult } from '@/src/types/conversation.types';
import { PersonRow, RowAction } from './PersonRow';

interface PeopleResultsProps {
    results: UserSearchResult[];
    loading: boolean;
    onOpenChat: (u: UserSearchResult) => void;
    onSendRequest: (userId: number) => Promise<void>;
    onAccept: (friendshipId: number) => Promise<void>;
    onRequestSent: (userId: number) => void;
}

/** People found by the search pill, with the action that fits the friendship state. */
export function PeopleResults({ results, loading, onOpenChat, onSendRequest, onAccept, onRequestSent }: PeopleResultsProps) {
    const t = useTranslations('contacts');
    const [sending, setSending] = useState<number | null>(null);

    const send = async (id: number) => {
        setSending(id);
        try { await onSendRequest(id); onRequestSent(id); } finally { setSending(null); }
    };

    return (
        <section aria-label={t('people')}>
            <p className="px-4 pt-3 pb-1 text-[12px] uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>{t('people')}</p>
            {loading ? (
                <div className="flex justify-center py-6">
                    <span className="w-5 h-5 rounded-full border-2 animate-spin"
                          style={{ borderColor: 'var(--accent-dim)', borderTopColor: 'var(--accent)' }} />
                </div>
            ) : results.length === 0 ? (
                <p className="px-4 py-3 text-[13px]" style={{ color: 'var(--text-3)' }}>{t('no_people')}</p>
            ) : results.map(u => (
                <PersonRow key={u.id} user={u}
                           onClick={u.friendshipStatus === 'ACCEPTED' ? () => onOpenChat(u) : undefined}
                           actions={
                               u.friendshipStatus === 'ACCEPTED' ? (
                                   <RowAction label={t('message')} onClick={() => onOpenChat(u)}><MessageCircle size={17} /></RowAction>
                               ) : u.friendshipStatus === 'PENDING' && u.isRequester ? (
                                   <span className="text-[12px] px-2" style={{ color: 'var(--text-3)' }}>{t('sent')}</span>
                               ) : u.friendshipStatus === 'PENDING' && u.friendshipId !== null ? (
                                   <RowAction label={t('accept')} tone="ok" onClick={() => void onAccept(u.friendshipId!)}><Check size={17} /></RowAction>
                               ) : (
                                   <RowAction label={t('add')} disabled={sending === u.id} onClick={() => void send(u.id)}><UserPlus size={17} /></RowAction>
                               )
                           } />
            ))}
        </section>
    );
}
