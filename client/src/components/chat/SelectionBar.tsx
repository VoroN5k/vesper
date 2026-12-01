'use client';

import { useTranslations } from 'next-intl';
import { Forward, Trash2, X } from 'lucide-react';

interface SelectionBarProps {
    count: number;
    atCap: boolean;
    canForward: boolean;
    canDelete: boolean;
    deleteBlockedReason: 'not_yours' | null;
    /** A forward or delete of the selection is running: no second run can start. */
    busy?: boolean;
    onForward: () => void;
    onDelete: () => void;
    onCancel: () => void;
}

/** Replaces the chat header while messages are selected: count, Forward, Delete, cancel. */
export function SelectionBar({ count, atCap, canForward, canDelete, deleteBlockedReason, busy = false, onForward, onDelete, onCancel }: SelectionBarProps) {
    const t = useTranslations('select');
    const action = (label: string, icon: React.ReactNode, onClick: () => void, enabled: boolean, title?: string, danger?: boolean) => (
        <button type="button" aria-label={label} title={title ?? label} disabled={!enabled} onClick={onClick}
                className="h-10 px-3 rounded-full flex items-center gap-1.5 text-[14px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white/5"
                style={{ color: danger ? 'var(--red)' : 'var(--text-1)' }}>
            {icon}<span className="hidden sm:inline">{label}</span>
        </button>
    );

    return (
        <div className="shrink-0 relative z-20 px-2 md:px-0 pt-2">
            <div className="glass mx-auto md:max-w-[704px] h-[52px] rounded-full flex items-center gap-1 px-1.5">
                <button type="button" aria-label={t('cancel')} onClick={onCancel}
                        className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer hover:bg-white/5"
                        style={{ color: 'var(--text-2)' }}>
                    <X size={20} />
                </button>
                <div className="flex-1 min-w-0">
                    <p className="text-[16px] font-semibold" style={{ color: 'var(--text-1)' }}>{t('count', { count })}</p>
                    {atCap && <p className="text-[11px]" style={{ color: 'var(--highlight)' }}>{t('cap')}</p>}
                </div>
                {action(t('forward'), <Forward size={18} />, onForward, canForward && !busy)}
                {action(t('delete'), <Trash2 size={18} />, onDelete, canDelete && !busy,
                    deleteBlockedReason === 'not_yours' ? t('not_yours') : undefined, true)}
            </div>
        </div>
    );
}
