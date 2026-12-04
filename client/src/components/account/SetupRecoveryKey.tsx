'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Download, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';
import { AuthButton } from '@/src/components/auth/AuthButton';
import { AccountCard } from './AccountCard';
import { RecoveryCodeField } from './RecoveryCodeField';

type Pending = { recoveryKey: string; commit(retyped: string): Promise<AccountState | 'mismatch' | 'taken'> };

/** First device of a new account: show the recovery code once, then require it retyped. */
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

    const submit = async (e: FormEvent) => {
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

    if (step === 'retype') {
        return (
            <AccountCard owl="idle" title={t('verify_title')}>
                <form method="post" onSubmit={submit} className="space-y-3" noValidate>
                    <RecoveryCodeField label={t('setup_retype_label')} value={retyped} onChange={setRetyped}
                                       error={error} autoFocus />
                    <AuthButton type="submit" loading={busy} disabled={!retyped}>{t('continue')}</AuthButton>
                </form>
                <button type="button" onClick={() => { setStep('show'); setError(null); }}
                        className="block mx-auto mt-3 text-[13px] cursor-pointer" style={{ color: 'var(--highlight)' }}>
                    {t('show_again')}
                </button>
            </AccountCard>
        );
    }

    return (
        <AccountCard owl="idle" title={t('setup_title')}>
            <p className="text-center text-[13.5px] leading-snug mb-4" style={{ color: 'var(--text-2)' }}>{t('setup_body')}</p>
            <div className="rounded-[14px] px-3 py-3 mb-3 text-center" style={{ background: 'var(--bg-elevated)' }}>
                {pending
                    ? <p className="font-code text-[15px] tracking-[0.08em] select-all break-all" style={{ color: 'var(--text-1)' }}>{pending.recoveryKey}</p>
                    : error
                        ? <p role="alert" className="text-[13px]" style={{ color: 'var(--red)' }}>{error}</p>
                        : <Loader2 size={16} className="animate-spin inline" />}
            </div>
            <div className="flex gap-2 mb-3">
                <AuthButton type="button" variant="ghost" onClick={copy} disabled={!pending}>
                    <span className="inline-flex items-center gap-1.5">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? t('copied') : t('copy')}</span>
                </AuthButton>
                <AuthButton type="button" variant="ghost" onClick={download} disabled={!pending}>
                    <span className="inline-flex items-center gap-1.5"><Download size={14} />{t('download')}</span>
                </AuthButton>
            </div>
            <AuthButton type="button" onClick={() => setStep('retype')} disabled={!pending}>{t('setup_saved')}</AuthButton>
        </AccountCard>
    );
}
