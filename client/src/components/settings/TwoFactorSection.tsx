'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { ShieldCheck, ShieldOff, Copy, Check, Loader2 } from 'lucide-react';
import api from '@/src/lib/axios';
import { getApiErrorMessage } from '@/src/lib/errors';
import { DigitCells } from '@/src/components/auth/DigitCells';
import { AuthField } from '@/src/components/auth/AuthField';
import { AuthButton } from '@/src/components/auth/AuthButton';

type Phase = 'idle' | 'setup' | 'disable';

interface SetupData {
    qrCodeDataUrl: string;
    manualEntry: string;
}

/** The manual key in groups of 4, easier to copy by hand. */
const groupKey = (key: string) => key.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');

export function TwoFactorSection() {
    const t = useTranslations('twoFactor');
    const [enabled, setEnabled] = useState(false);
    const [loading, setLoading] = useState(true);
    const [phase, setPhase] = useState<Phase>('idle');
    const [setupData, setSetupData] = useState<SetupData | null>(null);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [copied, setCopied] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const [enableCode, setEnableCode] = useState('');
    const [disableCode, setDisableCode] = useState('');
    const [disablePass, setDisablePass] = useState('');

    useEffect(() => {
        api.get('/auth/2fa/status')
            .then(r => setEnabled(r.data.enabled))
            .catch((e: unknown) => setError(getApiErrorMessage(e) ?? t('error_generic')))
            .finally(() => setLoading(false));
    }, [t]);

    const flash = (message: string) => {
        setSuccess(message);
        setTimeout(() => setSuccess(''), 4000);
    };

    const handleSetup = async () => {
        setError(''); setSubmitting(true);
        try {
            const { data } = await api.post('/auth/2fa/setup');
            setSetupData(data);
            setEnableCode('');
            setPhase('setup');
        } catch (e: unknown) {
            setError(getApiErrorMessage(e) ?? t('error_generic'));
        } finally { setSubmitting(false); }
    };

    const handleConfirm = async (token: string) => {
        if (submitting) return;
        setError(''); setSubmitting(true);
        try {
            await api.post('/auth/2fa/enable', { token });
            setEnabled(true);
            setPhase('idle');
            setSetupData(null);
            flash(t('enabled_ok'));
        } catch (e: unknown) {
            setError(getApiErrorMessage(e) ?? t('invalid_code'));
            setEnableCode('');
        } finally { setSubmitting(false); }
    };

    const handleDisable = async (e: FormEvent) => {
        e.preventDefault();
        if (disableCode.length !== 6 || !disablePass) return;
        setError(''); setSubmitting(true);
        try {
            await api.post('/auth/2fa/disable', { token: disableCode, password: disablePass });
            setEnabled(false);
            setPhase('idle');
            setDisableCode(''); setDisablePass('');
            flash(t('disabled_ok'));
        } catch (e2: unknown) {
            setError(getApiErrorMessage(e2) ?? t('error_generic'));
        } finally { setSubmitting(false); }
    };

    const copySecret = async () => {
        if (!setupData) return;
        await navigator.clipboard.writeText(setupData.manualEntry);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const backToIdle = () => { setPhase('idle'); setSetupData(null); setError(''); };

    if (loading) {
        return (
            <div className="p-5 flex items-center gap-2 text-sm" style={{ color: 'var(--text-3)' }}>
                <Loader2 size={14} className="animate-spin" />
                {t('loading')}
            </div>
        );
    }

    const pillClass = 'text-xs font-semibold px-3 py-1.5 rounded-full transition-colors cursor-pointer disabled:opacity-50';

    return (
        <div className="divide-y divide-white/5">
            <div className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center"
                         style={{ background: enabled ? 'rgba(52,211,153,0.14)' : 'rgba(255,255,255,0.06)' }}>
                        {enabled
                            ? <ShieldCheck size={16} style={{ color: 'var(--green)' }} />
                            : <ShieldOff size={16} style={{ color: 'var(--text-3)' }} />}
                    </div>
                    <div>
                        <p className="text-sm font-medium" style={{ color: 'var(--text-1)' }}>{t('title')}</p>
                        <p className="text-xs mt-0.5" style={{ color: enabled ? 'var(--green)' : 'var(--text-3)' }}>
                            {enabled ? t('status_on') : t('status_off')}
                        </p>
                    </div>
                </div>

                {phase === 'idle' && (enabled ? (
                    <button type="button" onClick={() => { setPhase('disable'); setError(''); }} className={pillClass}
                            style={{ color: 'var(--red)', background: 'rgba(255,107,139,0.10)' }}>
                        {t('disable')}
                    </button>
                ) : (
                    <button type="button" onClick={handleSetup} disabled={submitting} className={pillClass}
                            style={{ color: '#fff', background: 'var(--star)' }}>
                        {submitting ? t('loading') : t('enable')}
                    </button>
                ))}
            </div>

            {success && (
                <div role="status" className="px-5 py-3 text-xs font-medium flex items-center gap-2" style={{ color: 'var(--green)' }}>
                    <Check size={13} />{success}
                </div>
            )}
            {error && (
                <div role="alert" className="px-5 py-3 text-xs" style={{ color: 'var(--red)' }}>{error}</div>
            )}

            {phase === 'setup' && setupData && (
                <div className="px-5 py-5 space-y-4">
                    <div>
                        <p className="text-sm font-semibold mb-1" style={{ color: 'var(--text-1)' }}>{t('step1_title')}</p>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{t('step1_body')}</p>
                    </div>
                    <div className="flex justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element -- data: URL from our API, next/image adds nothing */}
                        <img src={setupData.qrCodeDataUrl} alt="" className="w-44 h-44 p-2 bg-white rounded-xl" />
                    </div>
                    <div>
                        <p className="text-xs mb-1.5" style={{ color: 'var(--text-2)' }}>{t('manual_key')}</p>
                        <div className="flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: 'var(--bg-elevated)' }}>
                            <code className="font-code text-xs flex-1 break-all select-all" style={{ color: 'var(--text-1)' }}>
                                {groupKey(setupData.manualEntry)}
                            </code>
                            <button type="button" onClick={copySecret} aria-label={t('copy')}
                                    className="shrink-0 p-1 rounded-lg cursor-pointer" style={{ color: 'var(--text-2)' }}>
                                {copied ? <Check size={14} style={{ color: 'var(--green)' }} /> : <Copy size={14} />}
                            </button>
                        </div>
                    </div>
                    <div>
                        <p className="text-sm font-semibold mb-3" style={{ color: 'var(--text-1)' }}>{t('step2_title')}</p>
                        <DigitCells size="sm" value={enableCode} onChange={setEnableCode} onComplete={handleConfirm}
                                    disabled={submitting} ariaLabel={t('code_label')} />
                    </div>
                    <div className="flex gap-2">
                        <AuthButton type="button" variant="ghost" onClick={backToIdle}>{t('cancel')}</AuthButton>
                        <AuthButton type="button" loading={submitting} disabled={enableCode.length < 6}
                                    onClick={() => handleConfirm(enableCode)}>{t('enable')}</AuthButton>
                    </div>
                </div>
            )}

            {phase === 'disable' && (
                <form method="post" onSubmit={handleDisable} className="px-5 py-5 space-y-4">
                    <div>
                        <p className="text-sm font-semibold mb-1" style={{ color: 'var(--text-1)' }}>{t('disable_title')}</p>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{t('disable_body')}</p>
                    </div>
                    <div>
                        <p className="text-xs mb-2" style={{ color: 'var(--text-2)' }}>{t('code_label')}</p>
                        <DigitCells size="sm" value={disableCode} onChange={setDisableCode} autoFocus ariaLabel={t('code_label')} />
                    </div>
                    <AuthField label={t('password_label')} revealable autoComplete="current-password"
                               placeholder={t('password_placeholder')}
                               value={disablePass} onChange={e => setDisablePass(e.target.value)} />
                    <div className="flex gap-2">
                        <AuthButton type="button" variant="ghost" onClick={backToIdle}>{t('cancel')}</AuthButton>
                        <AuthButton type="submit" loading={submitting}
                                    disabled={disableCode.length !== 6 || !disablePass}>{t('disable')}</AuthButton>
                    </div>
                </form>
            )}

            {phase === 'idle' && !enabled && (
                <p className="px-5 py-3 text-xs leading-relaxed" style={{ color: 'var(--text-3)' }}>{t('note')}</p>
            )}
        </div>
    );
}
