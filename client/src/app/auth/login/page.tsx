'use client';

import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useAuthStore } from '@/src/store/useAuthStore';
import api from '@/src/lib/axios';
import { AuthResponse, LoginResponse } from '@/src/types/auth.types';
import { userFromToken } from '@/src/lib/userFromToken';
import { getApiErrorMessage, getHttpStatus } from '@/src/lib/errors';
import { TwoFactorVerifyModal } from '@/src/components/auth/TwoFactorVerifyModal';
import { AuthShell } from '@/src/components/auth/AuthShell';
import { AuthField } from '@/src/components/auth/AuthField';
import { AuthButton } from '@/src/components/auth/AuthButton';

export default function LoginPage() {
    return <Suspense><LoginForm /></Suspense>;
}

function LoginForm() {
    const t = useTranslations('auth.login');
    const [isLoading, setIsLoading]     = useState(false);
    const [globalError, setGlobalError] = useState('');
    const setAuth = useAuthStore(s => s.setAuth);
    const { register, handleSubmit, formState: { errors } } = useForm<{ email: string; password: string }>();
    const verified = useSearchParams().get('verified') === 'true';

    // Short-lived token from the first step; held in memory only, never persisted.
    const [mfaToken, setMfaToken] = useState<string | null>(null);

    const completeLogin = (token: string) => {
        setAuth(userFromToken(token), token);
        sessionStorage.setItem('freshLogin', 'true');
        window.location.assign('/chat');
    };

    const onSubmit = async (data: { email: string; password: string }) => {
        setIsLoading(true); setGlobalError('');
        try {
            const res = await api.post<LoginResponse>('/auth/login', data);
            if ('mfaRequired' in res.data) {
                setMfaToken(res.data.mfaToken);
                return;
            }
            completeLogin(res.data.accessToken);
        } catch (e: unknown) {
            setGlobalError(getApiErrorMessage(e) || t('error_default'));
        } finally { setIsLoading(false); }
    };

    /** Second step. Returns false to let the modal show "invalid code". */
    const verifyCode = async (code: string): Promise<boolean> => {
        if (!mfaToken) return false;
        try {
            const res = await api.post<AuthResponse>('/auth/login/2fa', { mfaToken, code });
            completeLogin(res.data.accessToken);
            return true;
        } catch (e: unknown) {
            const status = getHttpStatus(e);
            const message = getApiErrorMessage(e) ?? '';
            // Too many attempts, or the 5-minute 2FA session expired: start over.
            if (status === 429 || /session/i.test(message)) {
                setMfaToken(null);
                setGlobalError(message || t('error_default'));
            }
            return false;
        }
    };

    return (
        <AuthShell>
            <h1 className="text-center text-[20px] font-semibold">{t('title')}</h1>
            <p className="text-center text-[13.5px] mt-1.5 mb-5" style={{ color: 'var(--text-2)' }}>{t('subtitle')}</p>

            {verified && (
                <p role="status" className="text-center text-[13px] rounded-xl px-3 py-2 mb-4"
                   style={{ background: 'rgba(52,211,153,0.10)', color: 'var(--green)' }}>{t('verified')}</p>
            )}

            <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-3" noValidate>
                <AuthField
                    label={t('email_label')}
                    type="email"
                    placeholder="you@example.com"
                    autoComplete="email"
                    error={errors.email?.message}
                    {...register('email', {
                        required: t('email_required'),
                        pattern: { value: /^\S+@\S+$/i, message: t('email_invalid') },
                    })}
                />
                <AuthField
                    label={t('password_label')}
                    revealable
                    autoComplete="current-password"
                    error={errors.password?.message}
                    {...register('password', { required: t('password_required') })}
                />
                <div className="flex justify-end">
                    <Link href="/auth/forgot-password" className="text-[13px]" style={{ color: 'var(--highlight)' }}>
                        {t('forgot')}
                    </Link>
                </div>

                {globalError && (
                    <p role="alert" className="text-[13px] rounded-xl px-3 py-2"
                       style={{ background: 'rgba(255,107,139,0.10)', color: 'var(--red)' }}>{globalError}</p>
                )}

                <AuthButton type="submit" loading={isLoading}>
                    {isLoading ? t('submitting') : t('submit')}
                </AuthButton>
            </form>

            <p className="text-center text-[13px] mt-4" style={{ color: 'var(--text-2)' }}>
                {t('no_account')}{' '}
                <Link href="/auth/register" className="font-medium" style={{ color: 'var(--highlight)' }}>
                    {t('register_link')}
                </Link>
            </p>

            {mfaToken && (
                <TwoFactorVerifyModal onVerify={verifyCode} onCancel={() => setMfaToken(null)} />
            )}
        </AuthShell>
    );
}
