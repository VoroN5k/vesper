'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { mailLocale } from '@/src/lib/ui/mailLocale';
import api from '@/src/lib/axios';
import { getApiErrorMessage } from '@/src/lib/errors';
import { AuthShell } from '@/src/components/auth/AuthShell';
import { AuthField } from '@/src/components/auth/AuthField';
import { AuthButton } from '@/src/components/auth/AuthButton';

const RESEND_COOLDOWN = 60; // seconds

export default function VerifyPendingPage() {
    return <Suspense><VerifyPending /></Suspense>;
}

function VerifyPending() {
    const t = useTranslations('auth.verify_pending');
    const searchParams = useSearchParams();
    const locale = mailLocale(useLocale());
    const queryEmail = searchParams.get('email') ?? '';
    const invalidLink = searchParams.get('error') === 'invalid-token';

    const [email, setEmail] = useState(queryEmail);
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState('');
    const [cooldown, setCooldown] = useState(0);

    useEffect(() => {
        if (cooldown <= 0) return;
        const id = setInterval(() => setCooldown(c => c - 1), 1000);
        return () => clearInterval(id);
    }, [cooldown]);

    const handleResend = async () => {
        const address = email.trim();
        if (!address || sending || cooldown > 0) return;
        setSending(true);
        setError('');
        setSent(false);
        try {
            await api.post('/auth/resend-verification', { email: address, locale });
            setSent(true);
            setCooldown(RESEND_COOLDOWN);
        } catch (e: unknown) {
            setError(getApiErrorMessage(e) ?? t('error_default'));
        } finally {
            setSending(false);
        }
    };

    return (
        <AuthShell owl={invalidLink ? 'error' : 'sleep'}>
            <h1 className="text-center text-[20px] font-semibold">{invalidLink ? t('invalid_title') : t('title')}</h1>
            <p className="text-center text-[13.5px] mt-1.5 mb-5 leading-snug" style={{ color: 'var(--text-2)' }}>
                {invalidLink
                    ? t('invalid_body')
                    : t.rich('subtitle', {
                        email: queryEmail || '…',
                        b: chunks => <b style={{ color: 'var(--text-1)' }}>{chunks}</b>,
                    })}
            </p>

            {!queryEmail && (
                <AuthField label={t('email_label')} type="email" autoComplete="email" className="mb-3"
                           value={email} onChange={e => setEmail(e.target.value)} />
            )}

            {sent && <p role="status" className="text-center text-[13px] mb-3" style={{ color: 'var(--green)' }}>{t('resent')}</p>}
            {error && <p role="alert" className="text-center text-[13px] mb-3" style={{ color: 'var(--red)' }}>{error}</p>}

            <AuthButton type="button" variant={invalidLink ? 'primary' : 'ghost'} loading={sending}
                        disabled={!email.trim() || cooldown > 0} onClick={handleResend}>
                {sending ? t('resending') : t('resend')}
            </AuthButton>
            {cooldown > 0 && (
                <p className="text-center text-[12px] mt-2" style={{ color: 'var(--text-3)' }}>{t('cooldown', { seconds: cooldown })}</p>
            )}

            <p className="text-center text-[12.5px] mt-4" style={{ color: 'var(--text-2)' }}>{t('spam_note')}</p>
            <Link href="/auth/login" className="block text-center text-[13px] mt-1" style={{ color: 'var(--highlight)' }}>
                {t('back_to_login')}
            </Link>
        </AuthShell>
    );
}
