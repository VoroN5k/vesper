'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import api from '@/src/lib/axios';
import { getApiErrorMessage } from '@/src/lib/errors';
import { AuthShell } from '@/src/components/auth/AuthShell';
import { AuthField } from '@/src/components/auth/AuthField';
import { AuthButton } from '@/src/components/auth/AuthButton';

export default function ResetPasswordPage() {
    return <Suspense><ResetPassword /></Suspense>;
}

function ResetPassword() {
    const t = useTranslations('auth.reset_password');
    const router = useRouter();
    const token = useSearchParams().get('token') ?? '';

    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!success) return;
        const id = setTimeout(() => router.push('/auth/login'), 3000);
        return () => clearTimeout(id);
    }, [success, router]);

    const validate = () => {
        if (password.length < 6) return t('password_min');
        if (password !== confirm) return t('confirm_mismatch');
        return '';
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        const err = validate();
        if (err) { setError(err); return; }
        setLoading(true); setError('');
        try {
            await api.post('/auth/reset-password', { token, newPassword: password });
            setSuccess(true);
        } catch (e2: unknown) {
            setError(getApiErrorMessage(e2) ?? t('error_default'));
        } finally {
            setLoading(false);
        }
    };

    if (!token) {
        return (
            <AuthShell owl="error">
                <h1 className="text-center text-[20px] font-semibold">{t('invalid_link')}</h1>
                <p className="text-center text-[13.5px] mt-1.5 mb-5" style={{ color: 'var(--text-2)' }}>{t('invalid_body')}</p>
                <Link href="/auth/forgot-password"
                      className="flex items-center justify-center w-full h-11 rounded-full text-[15px] font-semibold text-white"
                      style={{ background: 'var(--star)' }}>
                    {t('request_new')}
                </Link>
            </AuthShell>
        );
    }

    if (success) {
        return (
            <AuthShell owl="happy">
                <h1 className="text-center text-[20px] font-semibold">{t('title')}</h1>
                <p role="status" className="text-center text-[13.5px] mt-2" style={{ color: 'var(--text-2)' }}>{t('success')}</p>
            </AuthShell>
        );
    }

    return (
        <AuthShell>
            <h1 className="text-center text-[20px] font-semibold">{t('title')}</h1>
            <p className="text-center text-[13.5px] mt-1.5 mb-5 leading-snug" style={{ color: 'var(--text-2)' }}>{t('subtitle')}</p>
            <form method="post" onSubmit={handleSubmit} className="space-y-3" noValidate>
                <AuthField label={t('password_label')} revealable autoComplete="new-password"
                           value={password} onChange={e => setPassword(e.target.value)} />
                <AuthField label={t('confirm_label')} revealable autoComplete="new-password"
                           value={confirm} onChange={e => setConfirm(e.target.value)} />
                {error && (
                    <p role="alert" className="text-[13px] rounded-xl px-3 py-2"
                       style={{ background: 'rgba(255,107,139,0.10)', color: 'var(--red)' }}>{error}</p>
                )}
                <AuthButton type="submit" loading={loading}>{loading ? t('submitting') : t('submit')}</AuthButton>
            </form>
            <Link href="/auth/login" className="block text-center text-[13px] mt-4" style={{ color: 'var(--highlight)' }}>
                {t('back_to_login')}
            </Link>
        </AuthShell>
    );
}
