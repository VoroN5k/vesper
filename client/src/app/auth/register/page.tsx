'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { mailLocale } from '@/src/lib/ui/mailLocale';
import Link from 'next/link';
import api from '@/src/lib/axios';
import { getApiErrorMessage } from '@/src/lib/errors';
import { TosModal } from '@/src/components/auth/TosModal';
import { AuthShell } from '@/src/components/auth/AuthShell';
import { AuthField } from '@/src/components/auth/AuthField';
import { AuthButton } from '@/src/components/auth/AuthButton';

interface RegisterFormValues {
    nickname: string;
    email: string;
    password: string;
    confirmPassword: string;
}

export default function RegisterPage() {
    const t = useTranslations('auth.register');
    const router = useRouter();
    const locale = mailLocale(useLocale());
    const [isLoading, setIsLoading] = useState(false);
    const [globalError, setGlobalError] = useState('');
    const [tosAccepted, setTosAccepted] = useState(false);
    const [showTos, setShowTos] = useState(false);

    const { register, handleSubmit, watch, formState: { errors } } = useForm<RegisterFormValues>({ mode: 'onTouched' });
    const password = watch('password', '');

    const onSubmit = async (data: RegisterFormValues) => {
        setIsLoading(true); setGlobalError('');
        try {
            await api.post('/auth/register', {
                email: data.email, password: data.password,
                confirmPassword: data.confirmPassword,
                nickname: data.nickname, tosAccepted, locale,
            });
            router.push(`/auth/verify-pending?email=${encodeURIComponent(data.email)}`);
        } catch (e: unknown) {
            // Taken email or nickname included: every field is on this screen and keeps its value.
            setGlobalError(getApiErrorMessage(e) || t('error_default'));
        } finally { setIsLoading(false); }
    };

    return (
        <AuthShell>
            <h1 className="text-center text-[20px] font-semibold">{t('title')}</h1>
            <p className="text-center text-[13.5px] mt-1.5 mb-5" style={{ color: 'var(--text-2)' }}>{t('subtitle')}</p>

            <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-3" noValidate>
                <AuthField
                    label={t('nickname_label')}
                    placeholder={t('nickname_placeholder')}
                    autoComplete="nickname"
                    error={errors.nickname?.message}
                    {...register('nickname', {
                        required: t('nickname_required'),
                        minLength: { value: 3, message: t('nickname_min') },
                    })}
                />
                <AuthField
                    label={t('email_label')}
                    type="email"
                    placeholder={t('email_placeholder')}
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
                    autoComplete="new-password"
                    hint={t('password_hint')}
                    error={errors.password?.message}
                    {...register('password', {
                        required: t('password_required'),
                        minLength: { value: 6, message: t('password_min') },
                    })}
                />
                <AuthField
                    label={t('confirm_label')}
                    revealable
                    autoComplete="new-password"
                    error={errors.confirmPassword?.message}
                    {...register('confirmPassword', {
                        required: t('confirm_required'),
                        validate: v => v === password || t('confirm_mismatch'),
                    })}
                />

                <label className="flex items-start gap-2.5 cursor-pointer text-[12.5px] leading-snug pt-1" style={{ color: 'var(--text-2)' }}>
                    <input type="checkbox" checked={tosAccepted} onChange={e => setTosAccepted(e.target.checked)}
                           className="mt-0.5 w-4 h-4 shrink-0 cursor-pointer" style={{ accentColor: 'var(--star)' }} />
                    <span>
                        {t('tos_agree')}{' '}
                        <button type="button" onClick={() => setShowTos(true)} className="inline text-left underline-offset-2 hover:underline cursor-pointer"
                                style={{ color: 'var(--highlight)' }}>
                            {t('tos_link')}
                        </button>
                    </span>
                </label>

                {globalError && (
                    <p role="alert" className="text-[13px] rounded-xl px-3 py-2"
                       style={{ background: 'rgba(255,107,139,0.10)', color: 'var(--red)' }}>{globalError}</p>
                )}

                <AuthButton type="submit" loading={isLoading} disabled={!tosAccepted}>
                    {isLoading ? t('submitting') : t('submit')}
                </AuthButton>
            </form>

            <p className="text-center text-[13px] mt-4" style={{ color: 'var(--text-2)' }}>
                {t('has_account')}{' '}
                <Link href="/auth/login" className="font-medium" style={{ color: 'var(--highlight)' }}>{t('login_link')}</Link>
            </p>

            {showTos && <TosModal onClose={() => setShowTos(false)} />}
        </AuthShell>
    );
}
