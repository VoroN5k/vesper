'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { mailLocale } from '@/src/lib/ui/mailLocale';
import api from '@/src/lib/axios';
import { getApiErrorMessage } from '@/src/lib/errors';
import { AuthShell } from '@/src/components/auth/AuthShell';
import { AuthField } from '@/src/components/auth/AuthField';
import { AuthButton } from '@/src/components/auth/AuthButton';

export default function ForgotPasswordPage() {
    const t = useTranslations('auth.forgot_password');
    const locale = mailLocale(useLocale());
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!email.trim()) { setError(t('email_required')); return; }
        setLoading(true); setError('');
        try {
            await api.post('/auth/forgot-password', { email: email.trim(), locale });
            setSent(true);
        } catch (err: unknown) {
            setError(getApiErrorMessage(err) ?? t('error_default'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthShell owl={sent ? 'happy' : undefined}>
            <h1 className="text-center text-[20px] font-semibold">{t('title')}</h1>
            {sent ? (
                <p role="status" className="text-center text-[13.5px] mt-2 leading-snug" style={{ color: 'var(--text-2)' }}>{t('success')}</p>
            ) : (
                <>
                    <p className="text-center text-[13.5px] mt-1.5 mb-5 leading-snug" style={{ color: 'var(--text-2)' }}>{t('subtitle')}</p>
                    <form method="post" onSubmit={handleSubmit} className="space-y-3" noValidate>
                        <AuthField label={t('email_label')} type="email" autoComplete="email" placeholder="you@example.com"
                                   value={email} onChange={e => setEmail(e.target.value)} error={error || undefined} />
                        <AuthButton type="submit" loading={loading}>{loading ? t('submitting') : t('submit')}</AuthButton>
                    </form>
                </>
            )}
            <Link href="/auth/login" className="block text-center text-[13px] mt-4" style={{ color: 'var(--highlight)' }}>
                {t('back_to_login')}
            </Link>
        </AuthShell>
    );
}
