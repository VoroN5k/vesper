'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';
import { AuthButton } from '@/src/components/auth/AuthButton';
import { RecoveryCodeField } from './RecoveryCodeField';

/** Unlocks this device with the recovery code (fallback when no own device can approve). */
export function RecoveryKeyInput({ onUnlock }: Readonly<{ onUnlock: (input: string) => Promise<AccountState | 'bad_key' | 'typo'> }>) {
    const t = useTranslations('account');
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        const res = await onUnlock(value).catch(() => null);
        setBusy(false);
        if (res === 'typo') setError(t('rk_typo'));
        else if (res === 'bad_key') setError(t('rk_bad_key'));
        else if (res === null) setError(t('error_network'));
        else if (res.kind === 'error') setError(res.reason === 'device_limit' ? t('error_device_limit') : t('error_network'));
    };

    return (
        <form method="post" onSubmit={submit} className="space-y-3" noValidate>
            <RecoveryCodeField label={t('rk_label')} value={value} onChange={setValue} error={error} autoFocus />
            <AuthButton type="submit" loading={busy} disabled={!value}>{t('rk_submit')}</AuthButton>
        </form>
    );
}
