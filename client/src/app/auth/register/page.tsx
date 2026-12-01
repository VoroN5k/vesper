'use client';

import { useState, useEffect, Fragment } from 'react';
import { useForm } from 'react-hook-form';
import { getApiErrorMessage, getHttpStatus } from '@/src/lib/errors';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import api from '@/src/lib/axios';
import Link from 'next/link';
import { TosModal } from '@/src/components/auth/TosModal';

interface RegisterFormValues {
    nickname: string;
    email: string;
    password: string;
    confirmPassword: string;
}

// ── Background ──────────────────────────────────────────────────────────────

function Orbs() {
    return (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
            <div style={{
                position: 'absolute', width: 600, height: 600,
                background: 'radial-gradient(circle, rgba(109,40,217,0.14) 0%, transparent 70%)',
                top: -200, right: -150, filter: 'blur(60px)',
                animation: 'oA 24s ease-in-out infinite',
            }} />
            <div style={{
                position: 'absolute', width: 500, height: 500,
                background: 'radial-gradient(circle, rgba(79,70,229,0.10) 0%, transparent 70%)',
                bottom: -100, left: -100, filter: 'blur(50px)',
                animation: 'oB 30s ease-in-out infinite',
            }} />
            <style jsx>{`
                @keyframes oA { 0%,100%{transform:translate(0,0)} 50%{transform:translate(-35px,45px)} }
                @keyframes oB { 0%,100%{transform:translate(0,0)} 50%{transform:translate(30px,-30px)} }
            `}</style>
        </div>
    );
}

// ── Shared auth primitives (same as login) ──────────────────────────────────

function AuthInput({
    label, error, rightSlot, hint, ...props
}: {
    label?: string; error?: string;
    rightSlot?: React.ReactNode; hint?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
    const [focused, setFocused] = useState(false);
    return (
        <div className="space-y-1.5">
            {(label || hint) && (
                <div className="flex items-center justify-between">
                    {label && <label className="text-[13px] text-white/40 font-medium">{label}</label>}
                    {hint  && <span className="text-[11px] text-white/20">{hint}</span>}
                </div>
            )}
            <div className="relative">
                <input
                    {...props}
                    onFocus={e => { setFocused(true); props.onFocus?.(e); }}
                    onBlur={e => { setFocused(false); props.onBlur?.(e); }}
                    className="w-full px-4 py-3 rounded-xl text-[15px] text-white/90 outline-none
                        placeholder:text-white/20 transition-all duration-200"
                    style={{
                        background: focused ? 'rgba(109,40,217,0.08)' : 'rgba(255,255,255,0.05)',
                        border: `1px solid ${focused ? 'rgba(139,92,246,0.55)' : 'rgba(255,255,255,0.08)'}`,
                        boxShadow: focused ? '0 0 0 3px rgba(109,40,217,0.12)' : 'none',
                        paddingRight: rightSlot ? 44 : undefined,
                    }}
                />
                {rightSlot && (
                    <div className="absolute right-3.5 top-1/2 -translate-y-1/2 z-10">{rightSlot}</div>
                )}
            </div>
            {error && <p className="text-[12px] text-red-400/80">↳ {error}</p>}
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

// ── Step indicator ──────────────────────────────────────────────────────────

function Steps({ current, labels }: { current: number; labels: string[] }) {
    return (
        <div className="flex items-center gap-0">
            {labels.map((label, i) => (
                <Fragment key={i}>
                    <div className="flex items-center gap-2">
                        <div
                            className="w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-semibold shrink-0 transition-all duration-300"
                            style={{
                                background: i < current
                                    ? 'rgba(109,40,217,0.9)'
                                    : i === current
                                    ? 'rgba(109,40,217,0.15)'
                                    : 'rgba(255,255,255,0.05)',
                                border: i <= current
                                    ? '1.5px solid rgba(139,92,246,0.6)'
                                    : '1.5px solid rgba(255,255,255,0.08)',
                                color: i < current ? '#fff' : i === current ? 'rgba(196,181,253,0.9)' : 'rgba(255,255,255,0.2)',
                                boxShadow: i === current ? '0 0 14px rgba(109,40,217,0.35)' : 'none',
                            }}
                        >
                            {i < current
                                ? <svg width="11" height="11" fill="none" stroke="white" strokeWidth="2.5" viewBox="0 0 24 24">
                                    <polyline points="20 6 9 17 4 12"/>
                                  </svg>
                                : i + 1}
                        </div>
                        <span className="text-[12px] hidden sm:block transition-colors duration-300"
                            style={{ color: i === current ? 'rgba(196,181,253,0.7)' : 'rgba(255,255,255,0.2)' }}>
                            {label}
                        </span>
                    </div>
                    {i < labels.length - 1 && (
                        <div className="flex-1 h-px mx-3 transition-all duration-300"
                            style={{ background: i < current ? 'rgba(139,92,246,0.45)' : 'rgba(255,255,255,0.07)' }} />
                    )}
                </Fragment>
            ))}
        </div>
    );
}

// ── Password strength ───────────────────────────────────────────────────────

function PasswordStrength({ password }: { password: string }) {
    if (!password) return null;
    const score = [
        password.length >= 8, /[A-Z]/.test(password),
        /[0-9]/.test(password), /[^A-Za-z0-9]/.test(password),
    ].filter(Boolean).length;

    const levels = [
        { label: 'Дуже слабкий', color: 'bg-red-500',     text: 'text-red-400' },
        { label: 'Слабкий',      color: 'bg-orange-400',  text: 'text-orange-400' },
        { label: 'Середній',     color: 'bg-yellow-400',  text: 'text-yellow-400' },
        { label: 'Сильний',      color: 'bg-emerald-400', text: 'text-emerald-400' },
        { label: 'Надійний',     color: 'bg-emerald-400', text: 'text-emerald-400' },
    ];
    const lv = levels[score] ?? levels[0];

    return (
        <div className="space-y-1.5 mt-2">
            <div className="flex gap-1">
                {[0,1,2,3].map(i => (
                    <div key={i} className={`h-0.5 flex-1 rounded-full transition-all duration-300
                        ${i < score ? lv.color : 'bg-white/10'}`} />
                ))}
            </div>
            <p className={`text-[11px] font-medium ${lv.text}`}>{lv.label}</p>
        </div>
    );
}

// ── Step slide animation ────────────────────────────────────────────────────

function StepContent({ stepKey, dir, children }: { stepKey: number; dir: 'fwd' | 'bwd'; children: React.ReactNode }) {
    return (
        <div
            key={stepKey}
            style={{ animation: `stepIn${dir === 'fwd' ? 'Fwd' : 'Bwd'} 280ms cubic-bezier(0.4,0,0.2,1) both` }}
        >
            {children}
            <style jsx>{`
                @keyframes stepInFwd { from { opacity:0; transform:translateX(16px);  } to { opacity:1; transform:translateX(0); } }
                @keyframes stepInBwd { from { opacity:0; transform:translateX(-16px); } to { opacity:1; transform:translateX(0); } }
            `}</style>
        </div>
    );
}

// ── MAIN ────────────────────────────────────────────────────────────────────

export default function RegisterPage() {
    const t = useTranslations('auth.register');
    const router = useRouter();

    const [step,       setStep]       = useState(0);
    const [dir,        setDir]        = useState<'fwd' | 'bwd'>('fwd');
    const [showPass,   setShowPass]   = useState(false);
    const [showConf,   setShowConf]   = useState(false);
    const [isLoading,  setIsLoading]  = useState(false);
    const [globalError,setGlobalError]= useState('');
    const [tosAccepted,setTosAccepted]= useState(false);
    const [showTos,    setShowTos]    = useState(false);
    const [visible,    setVisible]    = useState(false);

    const { register, handleSubmit, watch, trigger, formState: { errors } } = useForm<RegisterFormValues>({ mode: 'onChange' });
    const password = watch('password', '');
    const nickname = watch('nickname', '');
    const email    = watch('email', '');

    const stepLabels = [t('step_identity'), t('step_credentials'), t('step_confirm')];

    useEffect(() => {
        const id = requestAnimationFrame(() => setVisible(true));
        return () => cancelAnimationFrame(id);
    }, []);

    const go = (n: number) => {
        setDir(n > step ? 'fwd' : 'bwd');
        setStep(n);
    };

    const handleNext = async () => {
        const fields: (keyof RegisterFormValues)[] =
            step === 0 ? ['nickname', 'email'] : ['password', 'confirmPassword'];
        const ok = await trigger(fields);
        if (ok) go(step + 1);
    };

    const onSubmit = async (data: RegisterFormValues) => {
        setIsLoading(true); setGlobalError('');
        try {
            await api.post('/auth/register', {
                email: data.email, password: data.password,
                confirmPassword: data.confirmPassword,
                nickname: data.nickname, tosAccepted,
            });
            router.push(`/auth/verify-pending?email=${encodeURIComponent(data.email)}`);
        } catch (e: unknown) {
            setGlobalError(getApiErrorMessage(e) || t('error_default'));
            // 409: email or nickname already taken — those fields live on step 1.
            // Any other error keeps the user where they are.
            if (getHttpStatus(e) === 409) go(0);
        } finally { setIsLoading(false); }
    };

    return (
        <div className="min-h-screen flex items-center justify-center px-4 py-12 relative overflow-hidden"
            style={{ background: 'linear-gradient(160deg, #06040e 0%, #080614 50%, #060810 100%)' }}>
            <Orbs />

            <div className="relative z-10 w-full max-w-[460px]"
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

                    <div className="h-px"
                        style={{ background: 'linear-gradient(90deg, transparent, rgba(139,92,246,0.45), transparent)' }} />

                    <div className="px-7 py-7 space-y-6">
                        {/* Header */}
                        <div>
                            <h1 className="text-[22px] font-bold text-white/95 mb-3">{t('title')}</h1>
                            <Steps current={step} labels={stepLabels} />
                        </div>

                        {/* Form */}
                        <form method="post" onSubmit={handleSubmit(onSubmit)}>
                            <div className="min-h-[220px]">

                                {/* Step 0: Identity */}
                                {step === 0 && (
                                    <StepContent stepKey={0} dir={dir}>
                                        <div className="space-y-4">
                                            <AuthInput
                                                label={t('nickname_label')}
                                                placeholder={t('nickname_placeholder')}
                                                hint={t('nickname_hint')}
                                                autoComplete="username"
                                                error={errors.nickname?.message as string}
                                                {...register('nickname', {
                                                    required: t('nickname_required'),
                                                    minLength: { value: 3, message: t('nickname_min') },
                                                })}
                                            />
                                            <AuthInput
                                                label={t('email_label')}
                                                type="email"
                                                placeholder={t('email_placeholder')}
                                                autoComplete="email"
                                                error={errors.email?.message as string}
                                                {...register('email', {
                                                    required: t('email_required'),
                                                    pattern: { value: /^\S+@\S+$/i, message: t('email_invalid') },
                                                })}
                                            />
                                            <p className="text-[12px] text-white/25 leading-relaxed px-1">
                                                {t('email_note')}
                                            </p>
                                        </div>
                                    </StepContent>
                                )}

                                {/* Step 1: Password */}
                                {step === 1 && (
                                    <StepContent stepKey={1} dir={dir}>
                                        <div className="space-y-4">
                                            <AuthInput
                                                label={t('password_label')}
                                                type={showPass ? 'text' : 'password'}
                                                placeholder={t('password_placeholder')}
                                                hint={t('password_hint')}
                                                autoComplete="new-password"
                                                error={errors.password?.message as string}
                                                rightSlot={<EyeToggle show={showPass} onToggle={() => setShowPass(s => !s)} />}
                                                {...register('password', {
                                                    required: t('password_required'),
                                                    minLength: { value: 6, message: t('password_min') },
                                                })}
                                            />
                                            <PasswordStrength password={password} />

                                            <AuthInput
                                                label={t('confirm_label')}
                                                type={showConf ? 'text' : 'password'}
                                                placeholder={t('confirm_placeholder')}
                                                autoComplete="new-password"
                                                error={errors.confirmPassword?.message as string}
                                                rightSlot={<EyeToggle show={showConf} onToggle={() => setShowConf(s => !s)} />}
                                                {...register('confirmPassword', {
                                                    required: t('confirm_required'),
                                                    validate: v => v === password || t('confirm_mismatch'),
                                                })}
                                            />
                                        </div>
                                    </StepContent>
                                )}

                                {/* Step 2: Confirm */}
                                {step === 2 && (
                                    <StepContent stepKey={2} dir={dir}>
                                        <div className="space-y-4">
                                            {/* Summary */}
                                            <div className="flex items-center gap-3 px-4 py-3.5 rounded-xl"
                                                style={{ background: 'rgba(109,40,217,0.08)', border: '1px solid rgba(255,255,255,0.07)' }}>
                                                <div className="w-10 h-10 rounded-full flex items-center justify-center text-[18px] shrink-0"
                                                    style={{ background: 'rgba(109,40,217,0.2)' }}>
                                                    {(nickname?.[0] ?? '?').toUpperCase()}
                                                </div>
                                                <div>
                                                    <p className="text-[15px] font-semibold text-white/90">{nickname || '—'}</p>
                                                    <p className="text-[12px] text-white/35">{email || '—'}</p>
                                                </div>
                                                <div className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded-full"
                                                    style={{ background: 'rgba(52,211,153,0.1)', border: '1px solid rgba(52,211,153,0.2)' }}>
                                                    <svg width="10" height="10" fill="none" stroke="rgba(52,211,153,0.9)" strokeWidth="2.5" viewBox="0 0 24 24">
                                                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round"/>
                                                    </svg>
                                                    <span className="text-[10px] text-emerald-400/80 font-medium">E2E</span>
                                                </div>
                                            </div>

                                            {/* Email note */}
                                            <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl"
                                                style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.14)' }}>
                                                <svg width="13" height="13" fill="none" stroke="rgba(251,191,36,0.7)" strokeWidth="2" viewBox="0 0 24 24" className="shrink-0 mt-0.5">
                                                    <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                                                </svg>
                                                <p className="text-[12px] text-amber-400/60 leading-relaxed">
                                                    {t('confirm_email_note')}
                                                </p>
                                            </div>

                                            {/* TOS */}
                                            <label className="flex items-start gap-3 cursor-pointer rounded-xl px-4 py-3 transition-colors"
                                                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                                                <div className="relative flex items-center justify-center mt-0.5 shrink-0">
                                                    <input type="checkbox" checked={tosAccepted}
                                                        onChange={e => setTosAccepted(e.target.checked)}
                                                        className="peer appearance-none w-4 h-4 border-2 border-white/20 rounded bg-transparent
                                                            checked:bg-violet-500 checked:border-violet-500 transition-all cursor-pointer" />
                                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3"
                                                        className="absolute pointer-events-none opacity-0 peer-checked:opacity-100 transition-opacity">
                                                        <polyline points="20 6 9 17 4 12"/>
                                                    </svg>
                                                </div>
                                                <p className="text-[13px] text-white/50 leading-relaxed">
                                                    {t('tos_agree')}{' '}
                                                    <button type="button"
                                                        onClick={e => { e.preventDefault(); setShowTos(true); }}
                                                        className="text-violet-400 hover:text-violet-300 underline transition-colors">
                                                        {t('tos_link')}
                                                    </button>
                                                </p>
                                            </label>
                                        </div>
                                    </StepContent>
                                )}
                            </div>

                            {/* Server error — shown on whichever step the user is on */}
                            {globalError && (
                                <div role="alert" className="flex items-start gap-2.5 px-4 py-3 mt-4 rounded-xl"
                                    style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.18)' }}>
                                    <svg width="13" height="13" fill="none" stroke="rgba(248,113,113,0.8)" strokeWidth="2" viewBox="0 0 24 24" className="shrink-0 mt-0.5">
                                        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                                    </svg>
                                    <p className="text-[13px] text-red-400/80">{globalError}</p>
                                </div>
                            )}

                            {/* Navigation */}
                            <div className="flex gap-3 mt-6">
                                {step > 0 && (
                                    <button type="button" onClick={() => go(step - 1)}
                                        className="px-5 py-3.5 rounded-xl text-[14px] text-white/40 hover:text-white/60 transition-colors"
                                        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
                                        ← {t('back')}
                                    </button>
                                )}

                                {step < 2
                                    ? <PrimaryButton type="button" onClick={handleNext}>
                                        {t('next')}
                                        <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                                            <path d="M5 12h14M12 5l7 7-7 7"/>
                                        </svg>
                                      </PrimaryButton>
                                    : <PrimaryButton type="submit" loading={isLoading} disabled={!tosAccepted}>
                                        {t('submit')}
                                        <svg width="14" height="14" fill="none" stroke="rgba(196,181,253,0.9)" strokeWidth="2" viewBox="0 0 24 24">
                                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/>
                                        </svg>
                                      </PrimaryButton>
                                }
                            </div>
                        </form>

                        <p className="text-center text-[13px] text-white/30">
                            {t('has_account')}{' '}
                            <Link href="/auth/login" className="text-violet-400 hover:text-violet-300 transition-colors font-medium">
                                {t('login_link')}
                            </Link>
                        </p>
                    </div>
                </div>

                <p className="text-center mt-5 text-[12px] text-white/15">
                    Ключі генеруються у вашому браузері · Ніхто не може їх прочитати
                </p>
            </div>

            {showTos && <TosModal onClose={() => setShowTos(false)} />}
        </div>
    );
}
