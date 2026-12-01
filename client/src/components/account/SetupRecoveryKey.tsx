'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, Download, KeyRound, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';
import { AccountCard } from './AccountCard';

type Pending = { recoveryKey: string; commit(retyped: string): Promise<AccountState | 'mismatch' | 'taken'> };

/** First device of a new account: show the Recovery Key once, then require it retyped. */
export function SetupRecoveryKey({ onCreateKeys }: Readonly<{ onCreateKeys: () => Promise<Pending> }>) {
    const t = useTranslations('account');
    const [pending, setPending] = useState<Pending | null>(null);
    const [step, setStep] = useState<'show' | 'retype'>('show');
    const [retyped, setRetyped] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        let alive = true;
        onCreateKeys().then((p) => { if (alive) setPending(p); }, () => { if (alive) setError(t('error_network')); });
        return () => { alive = false; };
    }, [onCreateKeys, t]);

    const copy = async () => {
        if (!pending) return;
        await navigator.clipboard.writeText(pending.recoveryKey).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const download = () => {
        if (!pending) return;
        const blob = new Blob([`${t('file_heading')}\n\n${pending.recoveryKey}\n`], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'vesper-recovery-key.txt';
        a.click();
        URL.revokeObjectURL(url);
    };

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!pending || busy) return;
        setBusy(true);
        setError(null);
        const res = await pending.commit(retyped).catch(() => null);
        setBusy(false);
        if (res === 'mismatch') setError(t('setup_mismatch'));
        else if (res === 'taken') setError(t('setup_taken'));
        else if (res === null || res.kind === 'error') setError(t('error_network'));
    };

    return (
        <AccountCard icon={<KeyRound size={18} style={{ color: 'var(--accent-bright)' }} />} title={t('setup_title')}>
            {step === 'show' ? (
                <>
                    <p className="text-[13px] leading-relaxed mb-4" style={{ color: 'var(--text-2)' }}>{t('setup_body')}</p>
                    <div className="rounded-xl px-4 py-3 mb-3 font-mono text-[15px] tracking-wider text-center select-all break-all"
                         style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border)', color: 'var(--text-1)' }}>
                        {pending ? pending.recoveryKey : <Loader2 size={16} className="animate-spin inline" />}
                    </div>
                    <div className="flex gap-2 mb-5">
                        <button type="button" onClick={copy} disabled={!pending}
                                className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-[12px] cursor-pointer disabled:opacity-40"
                                style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}>
                            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? t('copied') : t('copy')}
                        </button>
                        <button type="button" onClick={download} disabled={!pending}
                                className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-[12px] cursor-pointer disabled:opacity-40"
                                style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}>
                            <Download size={13} /> {t('download')}
                        </button>
                    </div>
                    <button type="button" onClick={() => setStep('retype')} disabled={!pending}
                            className="w-full py-2.5 rounded-xl text-[13px] font-semibold text-white cursor-pointer disabled:opacity-40"
                            style={{ background: 'var(--accent)' }}>
                        {t('setup_saved')}
                    </button>
                </>
            ) : (
                <form onSubmit={submit}>
                    <label className="block text-[13px] mb-2" style={{ color: 'var(--text-2)' }}>{t('setup_retype_label')}</label>
                    <input value={retyped} onChange={(e) => setRetyped(e.target.value)} autoFocus spellCheck={false}
                           autoComplete="off" className="w-full rounded-xl px-4 py-3 font-mono text-[14px] outline-none mb-2"
                           style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border)', color: 'var(--text-1)' }} />
                    {error && <p className="text-[12px] mb-2" style={{ color: 'var(--red)' }}>{error}</p>}
                    <div className="flex gap-2 mt-3">
                        <button type="button" onClick={() => { setStep('show'); setError(null); }}
                                className="py-2.5 px-4 rounded-xl text-[13px] cursor-pointer"
                                style={{ color: 'var(--text-2)', border: '1px solid var(--border)' }}>
                            {t('back')}
                        </button>
                        <button type="submit" disabled={busy || !retyped.trim()}
                                className="flex-1 py-2.5 rounded-xl text-[13px] font-semibold text-white cursor-pointer disabled:opacity-40"
                                style={{ background: 'var(--accent)' }}>
                            {busy ? <Loader2 size={14} className="animate-spin inline" /> : t('continue')}
                        </button>
                    </div>
                </form>
            )}
        </AccountCard>
    );
}
