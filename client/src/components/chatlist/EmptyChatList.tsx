'use client';

import { useTranslations } from 'next-intl';
import { Owl } from '@/src/components/ui/Owl';

/** The chat list of a new account, before the first conversation. */
export function EmptyChatList() {
    const t = useTranslations('chatList');
    return (
        <div className="flex flex-col items-center px-6 py-10 text-center">
            <Owl mood="sleep" size={72} glow className="mb-3" />
            <p className="text-[14px]" style={{ color: 'var(--text-3)' }}>{t('empty')}</p>
        </div>
    );
}
