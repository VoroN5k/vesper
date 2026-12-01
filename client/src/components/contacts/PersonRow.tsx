'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Avatar } from '@/src/components/chat/Avatar';

interface PersonRowProps {
    user: { nickname: string; avatarUrl: string | null; isOnline: boolean; statusEmoji?: string | null };
    actions?: ReactNode;
    onClick?: () => void;
}

/** Dense person row (same rhythm as the chat list): avatar, name, online status, actions. */
export function PersonRow({ user, actions, onClick }: PersonRowProps) {
    const t = useTranslations('contacts');
    const Body = (
        <>
            <span className="relative shrink-0 py-1.5">
                <Avatar user={user} size="lg" className="md:w-10 md:h-10" />
                {user.isOnline && !user.statusEmoji && (
                    <span className="absolute bottom-1.5 right-0 w-3 h-3 rounded-full border-2"
                          style={{ background: 'var(--green)', borderColor: 'var(--bg-surface)' }} />
                )}
            </span>
            <span className="min-w-0 flex-1 py-2 md:py-1.5 self-stretch flex flex-col justify-center text-left">
                <span className="text-[16px] md:text-[14px] font-semibold truncate" style={{ color: 'var(--text-1)' }}>{user.nickname}</span>
                <span className="text-[13px] md:text-[12px]" style={{ color: user.isOnline ? 'var(--green)' : 'var(--text-3)' }}>
                    {user.isOnline ? t('online') : t('offline')}
                </span>
            </span>
        </>
    );
    return (
        <div className="flex items-center gap-3 pl-3 pr-3 md:mx-1 md:rounded-xl hover:bg-white/[0.04] transition-colors"
             style={{ borderBottom: '1px solid var(--border)' }}>
            {onClick
                ? <button type="button" onClick={onClick} className="flex-1 min-w-0 flex items-center gap-3 cursor-pointer">{Body}</button>
                : <span className="flex-1 min-w-0 flex items-center gap-3">{Body}</span>}
            {actions && <span className="flex items-center gap-1.5 shrink-0">{actions}</span>}
        </div>
    );
}

export function RowAction({ label, onClick, children, tone = 'accent', disabled }: {
    label: string; onClick: () => void; children: ReactNode; tone?: 'accent' | 'danger' | 'ok'; disabled?: boolean;
}) {
    const color = tone === 'danger' ? 'var(--red)' : tone === 'ok' ? 'var(--green)' : 'var(--accent-bright)';
    return (
        <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-90 disabled:opacity-40"
                style={{ color, background: 'rgba(255,255,255,0.06)' }}>
            {children}
        </button>
    );
}
