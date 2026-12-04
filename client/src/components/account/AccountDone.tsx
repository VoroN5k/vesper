'use client';

import { useTranslations } from 'next-intl';
import { AuthButton } from '@/src/components/auth/AuthButton';
import { AccountCard } from './AccountCard';

/** Shown once after setup, recovery or approval: the account is ready on this device. */
export function AccountDone({ onContinue }: Readonly<{ onContinue: () => void }>) {
    const t = useTranslations('account');
    return (
        <AccountCard owl="happy" title={t('done_title')}>
            <p className="text-center text-[13.5px] mb-5" style={{ color: 'var(--text-2)' }}>{t('done_body')}</p>
            <AuthButton type="button" onClick={onContinue} autoFocus>{t('done_cta')}</AuthButton>
        </AccountCard>
    );
}
