'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';
import type { PendingApproval } from '@/src/lib/v4/approval';
import { AccountCard } from './AccountCard';
import { RecoveryKeyInput } from './RecoveryKeyInput';
import { AuthButton } from '@/src/components/auth/AuthButton';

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
    const tDevices = useTranslations('devices');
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
        <AccountCard owl="idle" title={t('needs_keys_title')}>
            {mode === 'approval' ? (
                <>
                    <p className="text-center text-[13.5px] leading-snug mb-4" style={{ color: 'var(--text-2)' }}>
                        {t('needs_keys_body', { button: tDevices('approve_new') })}
                    </p>
                    {approvalFailed || startError ? (
                        <div className="text-center py-2">
                            <p role="alert" className="text-[13px] mb-3" style={{ color: 'var(--red)' }}>{startError ? t('error_network') : t('approval_failed')}</p>
                            <AuthButton type="button" onClick={restart}>{t('restart')}</AuthButton>
                        </div>
                    ) : approval ? (
                        <div className="flex flex-col items-center gap-2">
                            {qrUrl
                                // eslint-disable-next-line @next/next/no-img-element -- a local data: URL, nothing to optimize
                                ? <img src={qrUrl} alt={t('qr_alt')} width={200} height={200} className="rounded-xl bg-white p-2" />
                                : <div className="w-[200px] h-[200px] flex items-center justify-center"><Loader2 size={18} className="animate-spin" /></div>}
                            <p className="text-[12px] mt-1" style={{ color: 'var(--text-3)' }}>{t('code_label')}</p>
                            <p className="font-code text-[13.5px] tracking-[0.02em] whitespace-nowrap select-all" style={{ color: 'var(--text-1)' }}>{approval.code}</p>
                            <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>{t('expires_in', { seconds: secondsLeft })}</p>
                        </div>
                    ) : (
                        <div className="flex justify-center py-10"><Loader2 size={18} className="animate-spin" /></div>
                    )}
                    <button type="button" onClick={() => { onCancelApproval(); setMode('recovery'); }}
                            className="block mx-auto mt-4 text-[13px] cursor-pointer" style={{ color: 'var(--highlight)' }}>
                        {t('use_recovery_key')}
                    </button>
                </>
            ) : (
                <>
                    <RecoveryKeyInput onUnlock={p.onUnlock} />
                    <button type="button" onClick={() => setMode('approval')}
                            className="block mx-auto mt-4 text-[13px] cursor-pointer" style={{ color: 'var(--highlight)' }}>
                        {t('use_approval')}
                    </button>
                </>
            )}
            <button type="button" onClick={p.onLogout} className="block mx-auto mt-2 text-[12.5px] cursor-pointer" style={{ color: 'var(--text-3)' }}>
                {t('logout')}
            </button>
        </AccountCard>
    );
}
