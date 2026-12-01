'use client';

import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAccount } from '@/src/hooks/useAccount';

type Pending = {
    recoveryKey: string;
    commit(retyped: string, twoFactorCode?: string): Promise<'ok' | 'mismatch' | 'bad_2fa' | 'network'>;
};

/** Settings → new Recovery Key: replaces the server blob; the old key stops working. */
export function RecoveryKeySection() {
    const t = useTranslations('recovery');
    const account = useAccount();
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState<Pending | null>(null);
    const [step, setStep] = useState<'show' | 'retype'>('show');
    const [retyped, setRetyped] = useState('');
    const [twoFactorCode, setTwoFactorCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

    const reset = () => {
        setOpen(false); setPending(null); setStep('show'); setRetyped(''); setTwoFactorCode(''); setMessage(null);
    };

    const generate = async () => {
        setBusy(true);
        setMessage(null);
        const p = await account.replaceRecoveryKey().catch(() => null);
        setBusy(false);
        if (!p) setMessage({ ok: false, text: t('error_network') });
        setPending(p);
        setStep('show');
    };

    const commit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!pending) return;
        setBusy(true);
        setMessage(null);
        // The 2FA code is read now, at save time, so it has not expired.
        const res = await pending.commit(retyped, twoFactorCode.trim() || undefined).catch(() => 'network' as const);
        setBusy(false);
        if (res === 'ok') {
            setPending(null);
            setMessage({ ok: true, text: t('replaced') });
            return;
        }
        // Keep the new key: the user has already written it down.
        if (res === 'bad_2fa') setTwoFactorCode('');
        setMessage({ ok: false, text: res === 'mismatch' ? t('mismatch') : res === 'bad_2fa' ? t('bad_2fa') : t('error_network') });
    };

    const input = 'w-full rounded-xl px-3 py-2.5 text-[13px] bg-gray-100 dark:bg-white/[0.06] text-gray-900 dark:text-white/90 outline-none';
    const secondary = 'flex-1 py-2 rounded-xl text-[13px] bg-gray-100 dark:bg-white/[0.07] text-gray-700 dark:text-white/70 cursor-pointer';
    const primary = 'flex-1 py-2 rounded-xl text-[13px] font-semibold bg-violet-600 text-white disabled:opacity-40 cursor-pointer';
    return (
        <div className="mb-6">
            <p className="px-4 pb-1.5 text-[13px] text-gray-500 dark:text-white/40">{t('title')}</p>
            <div className="rounded-2xl overflow-hidden bg-white dark:bg-white/[0.05]">
                {!open ? (
                    <button onClick={() => setOpen(true)}
                            className="w-full flex items-center gap-3 px-4 py-3 text-[15px] text-gray-900 dark:text-white/90 cursor-pointer text-left">
                        <KeyRound size={17} className="text-amber-500" />
                        <span className="flex-1">{t('new_key')}</span>
                    </button>
                ) : (
                    <div className="p-4 space-y-3">
                        <p className="text-[13px] text-gray-600 dark:text-white/60">{t('explain')}</p>
                        {!pending ? (
                            !message?.ok && (
                                <div className="flex gap-2">
                                    <button onClick={reset} className={secondary}>{t('cancel')}</button>
                                    <button onClick={generate} disabled={busy} className={primary}>
                                        {busy ? <Loader2 size={14} className="animate-spin inline" /> : t('generate')}
                                    </button>
                                </div>
                            )
                        ) : step === 'show' ? (
                            <>
                                <p className="font-mono text-[14px] tracking-wider text-center select-all break-all rounded-xl py-3 bg-gray-100 dark:bg-white/[0.06] text-gray-900 dark:text-white/90">
                                    {pending.recoveryKey}
                                </p>
                                <div className="flex gap-2">
                                    <button onClick={reset} className={secondary}>{t('cancel')}</button>
                                    <button onClick={() => setStep('retype')} className={primary}>{t('saved_it')}</button>
                                </div>
                            </>
                        ) : (
                            <form onSubmit={commit} className="space-y-3">
                                <label className="block text-[13px] text-gray-600 dark:text-white/60">{t('retype')}</label>
                                <input value={retyped} onChange={(e) => setRetyped(e.target.value)} spellCheck={false} autoComplete="off"
                                       autoFocus className={`${input} font-mono`} />
                                <input value={twoFactorCode} onChange={(e) => setTwoFactorCode(e.target.value)} inputMode="numeric"
                                       maxLength={6} autoComplete="one-time-code" placeholder={t('two_factor_placeholder')} className={input} />
                                <div className="flex gap-2">
                                    <button type="button" onClick={() => { setStep('show'); setMessage(null); }} className={secondary}>
                                        {t('back')}
                                    </button>
                                    <button type="submit" disabled={busy || !retyped.trim()} className={primary}>
                                        {busy ? <Loader2 size={14} className="animate-spin inline" /> : t('save')}
                                    </button>
                                </div>
                            </form>
                        )}
                        {message && (
                            <p className={`text-[12px] ${message.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>{message.text}</p>
                        )}
                        {message?.ok && <button onClick={reset} className={`w-full ${secondary}`}>{t('done')}</button>}
                    </div>
                )}
            </div>
        </div>
    );
}
