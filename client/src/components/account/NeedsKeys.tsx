'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Loader2, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';
import type { PendingApproval } from '@/src/lib/v4/approval';
import { AccountCard } from './AccountCard';
import { RecoveryKeyInput } from './RecoveryKeyInput';

interface Props {
    approval: PendingApproval | null;
    approvalFailed: boolean;
    onStartApproval: () => Promise<PendingApproval>;
    onCancelApproval: () => void;
    onUnlock: (input: string) => Promise<AccountState | 'bad_key' | 'typo'>;
    onLogout: () => void;
}

/** A new device of an existing account: approve it from an own device, or use the Recovery Key. */
export function NeedsKeys(p: Readonly<Props>) {
    const t = useTranslations('account');
    const [mode, setMode] = useState<'approval' | 'recovery'>('approval');
    const [qr, setQr] = useState<{ text: string; url: string } | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const [startError, setStartError] = useState(false);
    const { approval, approvalFailed, onStartApproval, onCancelApproval } = p;

    useEffect(() => {
        if (mode !== 'approval' || approval || approvalFailed) return;
        onStartApproval().catch(() => setStartError(true));
    }, [mode, approval, approvalFailed, onStartApproval]);

    useEffect(() => () => onCancelApproval(), [onCancelApproval]);

    useEffect(() => {
        if (!approval) return;
        let alive = true;
        QRCode.toDataURL(approval.qrText, { margin: 1, width: 220 })
            .then((url) => { if (alive) setQr({ text: approval.qrText, url }); })
            .catch(() => undefined);
        return () => { alive = false; };
    }, [approval]);

    useEffect(() => {
        if (!approval) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [approval]);

    const qrUrl = approval && qr?.text === approval.qrText ? qr.url : null;
    const secondsLeft = approval ? Math.max(0, Math.round((Date.parse(approval.expiresAt) - now) / 1000)) : 0;
    const restart = () => { setStartError(false); onCancelApproval(); };

    return (
        <AccountCard icon={<Smartphone size={18} style={{ color: 'var(--accent-bright)' }} />} title={t('needs_keys_title')}>
            {mode === 'approval' ? (
                <>
                    <p className="text-[13px] leading-relaxed mb-4" style={{ color: 'var(--text-2)' }}>{t('needs_keys_body')}</p>
                    {approvalFailed || startError ? (
                        <div className="text-center py-4">
                            <p className="text-[13px] mb-3" style={{ color: 'var(--red)' }}>{startError ? t('error_network') : t('approval_failed')}</p>
                            <button onClick={restart} className="py-2 px-4 rounded-xl text-[13px] font-semibold text-white cursor-pointer"
                                    style={{ background: 'var(--accent)' }}>
                                {t('restart')}
                            </button>
                        </div>
                    ) : approval ? (
                        <div className="flex flex-col items-center gap-3">
                            {qrUrl
                                // eslint-disable-next-line @next/next/no-img-element -- a local data: URL, nothing to optimize
                                ? <img src={qrUrl} alt={t('qr_alt')} width={220} height={220} className="rounded-xl bg-white p-2" />
                                : <div className="w-[220px] h-[220px] flex items-center justify-center"><Loader2 size={18} className="animate-spin" /></div>}
                            <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>{t('code_label')}</p>
                            <p className="font-mono text-[14px] tracking-wider select-all text-center" style={{ color: 'var(--text-1)' }}>
                                {approval.code}
                            </p>
                            <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                                {t('expires_in', { seconds: secondsLeft })}
                            </p>
                        </div>
                    ) : (
                        <div className="flex justify-center py-10"><Loader2 size={18} className="animate-spin" /></div>
                    )}
                    <button onClick={() => { onCancelApproval(); setMode('recovery'); }}
                            className="w-full mt-5 py-2 text-[12px] cursor-pointer" style={{ color: 'var(--accent-bright)' }}>
                        {t('use_recovery_key')}
                    </button>
                </>
            ) : (
                <>
                    <RecoveryKeyInput onUnlock={p.onUnlock} />
                    <button onClick={() => setMode('approval')}
                            className="w-full mt-4 py-2 text-[12px] cursor-pointer" style={{ color: 'var(--accent-bright)' }}>
                        {t('use_approval')}
                    </button>
                </>
            )}
            <button onClick={p.onLogout} className="w-full mt-1 py-2 text-[12px] cursor-pointer" style={{ color: 'var(--text-3)' }}>
                {t('logout')}
            </button>
        </AccountCard>
    );
}
