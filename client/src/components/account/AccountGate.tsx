'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AccountState } from '@/src/lib/v4/accountSetup';
import type { PendingApproval } from '@/src/lib/v4/approval';
import { SetupRecoveryKey } from './SetupRecoveryKey';
import { NeedsKeys } from './NeedsKeys';
import { AccountCard } from './AccountCard';
import { AuthButton } from '@/src/components/auth/AuthButton';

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
            <AccountCard owl="idle" title={t('loading')}>
                <div className="flex justify-center py-2"><Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-3)' }} /></div>
            </AccountCard>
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
        <AccountCard owl="error" title={t('error_title')}>
            <p className="text-center text-[13.5px] leading-snug" style={{ color: 'var(--text-2)' }}>{message}</p>
            <div className="flex gap-2 mt-5">
                <AuthButton type="button" variant="ghost" onClick={p.onLogout}>{t('logout')}</AuthButton>
                <AuthButton type="button" onClick={p.onRetry}>{t('retry')}</AuthButton>
            </div>
        </AccountCard>
    );
}
