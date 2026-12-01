'use client';

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuthStore } from '@/src/store/useAuthStore';
import api from '@/src/lib/axios';
import { jwtDecode } from 'jwt-decode';
import { AuthResponse, JwtPayload, LoginResponse, User } from '@/src/types/auth.types';
import Link from 'next/link';
import { getApiErrorMessage, getHttpStatus } from '@/src/lib/errors';
import { TwoFactorVerifyModal } from '@/src/components/auth/TwoFactorVerifyModal';

// ── Background ──────────────────────────────────────────────────────────────

function Orbs() {
    return (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
            <div style={{
                position: 'absolute', width: 600, height: 600,
                background: 'radial-gradient(circle, rgba(109,40,217,0.14) 0%, transparent 70%)',
                top: -200, left: -150, filter: 'blur(60px)',
                animation: 'oA 22s ease-in-out infinite',
            }} />
            <div style={{
                position: 'absolute', width: 500, height: 500,
                background: 'radial-gradient(circle, rgba(79,70,229,0.10) 0%, transparent 70%)',
                bottom: -100, right: -100, filter: 'blur(50px)',
                animation: 'oB 28s ease-in-out infinite',
            }} />
            <style jsx>{`
                @keyframes oA { 0%,100%{transform:translate(0,0)} 50%{transform:translate(35px,45px)} }
                @keyframes oB { 0%,100%{transform:translate(0,0)} 50%{transform:translate(-30px,-35px)} }
            `}</style>
        </div>
    );
}

// ── Shared auth primitives ──────────────────────────────────────────────────

function AuthInput({
    label, error, rightSlot, className = '', ...props
}: {
    label?: string;
    error?: string;
    rightSlot?: React.ReactNode;
    className?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
    const [focused, setFocused] = useState(false);
    return (
        <div className="space-y-1.5">
            {label && (
                <label className="block text-[13px] text-white/40 font-medium">{label}</label>
            )}
            <div className="relative">
                <input
                    {...props}
                    onFocus={e => { setFocused(true); props.onFocus?.(e); }}
                    onBlur={e => { setFocused(false); props.onBlur?.(e); }}
                    className={`w-full px-4 py-3 rounded-xl text-[15px] text-white/90 outline-none
                        placeholder:text-white/20 transition-all duration-200 ${className}`}
                    style={{
                        background: focused ? 'rgba(109,40,217,0.08)' : 'rgba(255,255,255,0.05)',
                        border: `1px solid ${focused ? 'rgba(139,92,246,0.55)' : 'rgba(255,255,255,0.08)'}`,
                        boxShadow: focused ? '0 0 0 3px rgba(109,40,217,0.12)' : 'none',
                        paddingRight: rightSlot ? 44 : undefined,
                    }}
                />
                {rightSlot && (
                    <div className="absolute right-3.5 top-1/2 -translate-y-1/2 z-10">
                        {rightSlot}
                    </div>
                )}
            </div>
            {error && (
                <p className="text-[12px] text-red-400/80 flex items-center gap-1.5">
                    <span>↳</span> {error}
                </p>
            )}
        </div>
    );
}

function PrimaryButton({
    children, loading, ...props
}: { children: React.ReactNode; loading?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button
            {...props}
            disabled={loading || props.disabled}
            className="w-full py-3.5 rounded-xl text-[15px] font-medium text-white
                flex items-center justify-center gap-2
                transition-all duration-200 hover:scale-[1.015] active:scale-[0.99]
                disabled:opacity-40 disabled:cursor-not-allowed disabled:scale-100"
            style={{
                background: 'linear-gradient(135deg, rgba(109,40,217,0.92), rgba(79,70,229,0.92))',
                border: '1px solid rgba(139,92,246,0.4)',
                boxShadow: '0 0 28px rgba(109,40,217,0.22)',
            }}
        >
            {loading ? (
                <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="rgba(255,255,255,0.25)" strokeWidth="3"/>
                    <path d="M12 2a10 10 0 0110 10" stroke="white" strokeWidth="3" strokeLinecap="round"/>
                </svg>
            ) : children}
        </button>
    );
}

function EyeToggle({ show, onToggle }: { show: boolean; onToggle: () => void }) {
    return (
        <button type="button" onClick={onToggle}
            className="text-white/25 hover:text-white/60 transition-colors">
            {show
                ? <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                : <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                  </svg>
            }
        </button>
    );
}

// ── MAIN ────────────────────────────────────────────────────────────────────

export default function LoginPage() {
    const t = useTranslations('auth.login');
    const [showPass, setShowPass]       = useState(false);
    const [isLoading, setIsLoading]     = useState(false);
    const [globalError, setGlobalError] = useState('');
    const [visible, setVisible]         = useState(false);
    const setAuth = useAuthStore(s => s.setAuth);
    const { register, handleSubmit, formState: { errors } } = useForm<{ email: string; password: string }>();

    useEffect(() => {
        const id = requestAnimationFrame(() => setVisible(true));
        return () => cancelAnimationFrame(id);
    }, []);

    // Short-lived token from the first step; held in memory only, never persisted.
    const [mfaToken, setMfaToken] = useState<string | null>(null);

    const completeLogin = (token: string) => {
        const decoded = jwtDecode<JwtPayload>(token);
        const user: User = {
            id: decoded.sub, nickname: decoded.nickname,
            email: decoded.email, role: decoded.role, avatarUrl: decoded.avatarUrl,
        };
        setAuth(user, token);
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
        <div className="min-h-screen flex items-center justify-center px-4 py-12 relative overflow-hidden"
            style={{ background: 'linear-gradient(160deg, #06040e 0%, #080614 50%, #060810 100%)' }}>
            <Orbs />

            <div className="relative z-10 w-full max-w-[420px]"
                style={{
                    opacity: visible ? 1 : 0,
                    transform: visible ? 'translateY(0)' : 'translateY(18px)',
                    transition: 'opacity 500ms ease, transform 500ms cubic-bezier(0.4,0,0.2,1)',
                }}>

                {/* Logo */}
                <div className="flex justify-center mb-8">
                    <Link href="/" className="flex items-center gap-2.5 group">
                        <div className="w-9 h-9 rounded-xl flex items-center justify-center transition-all group-hover:scale-105"
                            style={{ background: 'rgba(109,40,217,0.25)', border: '1px solid rgba(139,92,246,0.35)' }}>
                            <svg width="16" height="16" fill="none" stroke="rgba(196,181,253,0.9)" strokeWidth="2.2" viewBox="0 0 24 24">
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                        </div>
                        <span className="font-bold text-[17px] tracking-tight"
                            style={{ background: 'linear-gradient(135deg, #e2d9f3, #a78bfa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                            VESPER
                        </span>
                    </Link>
                </div>

                {/* Card */}
                <div className="rounded-2xl overflow-hidden"
                    style={{
                        background: 'rgba(12,10,26,0.88)',
                        border: '1px solid rgba(255,255,255,0.07)',
                        backdropFilter: 'blur(24px)',
                        boxShadow: '0 32px 64px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.03) inset',
                    }}>

                    {/* Top accent */}
                    <div className="h-px"
                        style={{ background: 'linear-gradient(90deg, transparent, rgba(139,92,246,0.45), transparent)' }} />

                    <div className="px-7 py-7 space-y-6">
                        {/* Header */}
                        <div>
                            <h1 className="text-[22px] font-bold text-white/95 mb-1">{t('title')}</h1>
                            <p className="text-[14px] text-white/35">{t('subtitle')}</p>
                        </div>

                        {/* Form */}
                        <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                            <AuthInput
                                label={t('email_label')}
                                type="email"
                                placeholder="you@example.com"
                                autoComplete="email"
                                error={errors.email?.message as string}
                                {...register('email', {
                                    required: t('email_required'),
                                    pattern: { value: /^\S+@\S+$/i, message: t('email_invalid') },
                                })}
                            />

                            <AuthInput
                                label={t('password_label')}
                                type={showPass ? 'text' : 'password'}
                                placeholder="••••••••••"
                                autoComplete="current-password"
                                error={errors.password?.message as string}
                                rightSlot={<EyeToggle show={showPass} onToggle={() => setShowPass(s => !s)} />}
                                {...register('password', { required: t('password_required') })}
                            />

                            <div className="flex justify-end -mt-1">
                                <Link href="/auth/forgot-password"
                                    className="text-[13px] text-violet-400/70 hover:text-violet-300 transition-colors">
                                    {t('forgot')}
                                </Link>
                            </div>

                            {globalError && (
                                <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl"
                                    style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.18)' }}>
                                    <svg width="14" height="14" fill="none" stroke="rgba(248,113,113,0.8)" strokeWidth="2" viewBox="0 0 24 24" className="shrink-0 mt-0.5">
                                        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                                    </svg>
                                    <p className="text-[13px] text-red-400/80">{globalError}</p>
                                </div>
                            )}

                            <PrimaryButton type="submit" loading={isLoading}>
                                {t('submit')}
                                <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                                    <path d="M5 12h14M12 5l7 7-7 7"/>
                                </svg>
                            </PrimaryButton>
                        </form>

                        {mfaToken && (
                            <TwoFactorVerifyModal
                                title={t('mfa_title')}
                                subtitle={t('mfa_subtitle')}
                                onVerify={verifyCode}
                                onCancel={() => setMfaToken(null)}
                            />
                        )}

                        {/* Footer */}
                        <p className="text-center text-[13px] text-white/30">
                            {t('no_account')}{' '}
                            <Link href="/auth/register" className="text-violet-400 hover:text-violet-300 transition-colors font-medium">
                                {t('register_link')}
                            </Link>
                        </p>
                    </div>
                </div>

                <p className="text-center mt-5 text-[12px] text-white/15">
                    Захищено E2E · Без збору даних
                </p>
            </div>
        </div>
    );
}
