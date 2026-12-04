'use client';

import { useTranslations } from 'next-intl';
import { Owl } from '@/src/components/ui/Owl';

/** The chat pane before a conversation is opened. */
export function EmptyChat() {
    const t = useTranslations('chat');
    return (
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
            <Owl mood="idle" size={72} glow className="mb-4" />
            <p className="text-[15px] font-medium mb-1.5" style={{ color: 'var(--text-1)' }}>{t('empty_title')}</p>
            <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>{t('empty_body')}</p>
        </div>
    );
}
