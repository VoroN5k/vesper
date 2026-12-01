'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';

/** Unlocks this device with the Recovery Key (fallback when no own device can approve). */
export function RecoveryKeyInput({ onUnlock }: Readonly<{ onUnlock: (input: string) => Promise<AccountState | 'bad_key' | 'typo'> }>) {
    const t = useTranslations('account');
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        const res = await onUnlock(value).catch(() => null);
        setBusy(false);
        if (res === 'typo') setError(t('rk_typo'));
        else if (res === 'bad_key') setError(t('rk_bad_key'));
        else if (res === null) setError(t('error_network'));
        else if (res.kind === 'error') setError(res.reason === 'device_limit' ? t('error_device_limit') : t('error_network'));
    };

    return (
        <form onSubmit={submit}>
            <label className="block text-[13px] mb-2" style={{ color: 'var(--text-2)' }}>{t('rk_label')}</label>
            <input value={value} onChange={(e) => setValue(e.target.value)} autoFocus spellCheck={false} autoComplete="off"
                   placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                   className="w-full rounded-xl px-4 py-3 font-mono text-[14px] outline-none mb-2"
                   style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border)', color: 'var(--text-1)' }} />
            {error && <p className="text-[12px] mb-2" style={{ color: 'var(--red)' }}>{error}</p>}
            <button type="submit" disabled={busy || !value.trim()}
                    className="w-full mt-2 py-2.5 rounded-xl text-[13px] font-semibold text-white cursor-pointer disabled:opacity-40"
                    style={{ background: 'var(--accent)' }}>
                {busy ? <Loader2 size={14} className="animate-spin inline" /> : t('rk_submit')}
            </button>
        </form>
    );
}
