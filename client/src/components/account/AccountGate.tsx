'use client';

import { Loader2, ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';
import type { PendingApproval } from '@/src/lib/v4/approval';
import { SetupRecoveryKey } from './SetupRecoveryKey';
import { NeedsKeys } from './NeedsKeys';
import { AccountCard } from './AccountCard';

type CreateKeys = () => Promise<{ recoveryKey: string; commit(retyped: string): Promise<AccountState | 'mismatch' | 'taken'> }>;

interface Props {
    state: AccountState | { kind: 'loading' };
    approval: PendingApproval | null;
    approvalFailed: boolean;
    onCreateKeys: CreateKeys;
    onUnlock: (input: string) => Promise<AccountState | 'bad_key' | 'typo'>;
    onStartApproval: () => Promise<PendingApproval>;
    onCancelApproval: () => void;
    onRetry: () => void;
    onLogout: () => void;
}

/** Shown instead of the chat until this device has the account keys. */
export function AccountGate(p: Readonly<Props>) {
    const t = useTranslations('account');

    if (p.state.kind === 'loading' || p.state.kind === 'ready') {
        return (
            <div className="flex-1 flex items-center justify-center" style={{ minHeight: '100dvh', background: 'var(--bg-base)' }}>
                <Loader2 size={22} className="animate-spin" style={{ color: 'var(--accent)' }} />
            </div>
        );
    }
    if (p.state.kind === 'needs-setup') {
        return <SetupRecoveryKey onCreateKeys={p.onCreateKeys} />;
    }
    if (p.state.kind === 'needs-keys') {
        return (
            <NeedsKeys
                approval={p.approval} approvalFailed={p.approvalFailed}
                onStartApproval={p.onStartApproval} onCancelApproval={p.onCancelApproval}
                onUnlock={p.onUnlock} onLogout={p.onLogout}
            />
        );
    }
    const message = {
        inconsistent_account: t('error_inconsistent'),
        device_limit: t('error_device_limit'),
        network: t('error_network'),
    }[p.state.reason];
    return (
        <AccountCard icon={<ShieldAlert size={20} className="text-amber-400" />} title={t('error_title')}>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{message}</p>
            <div className="flex gap-2 mt-5">
                <button onClick={p.onRetry} className="flex-1 py-2.5 rounded-xl text-[13px] font-semibold text-white cursor-pointer"
                        style={{ background: 'var(--accent)' }}>
                    {t('retry')}
                </button>
                <button onClick={p.onLogout} className="py-2.5 px-4 rounded-xl text-[13px] cursor-pointer"
                        style={{ color: 'var(--text-2)', border: '1px solid var(--border)' }}>
                    {t('logout')}
                </button>
            </div>
        </AccountCard>
    );
}
