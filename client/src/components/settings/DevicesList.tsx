'use client';

import { useCallback, useEffect, useState } from 'react';
import { BodyPortal } from '@/src/components/ui/BodyPortal';
import { Laptop, Loader2, LogOut, ShieldPlus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAccount, type DeviceInfo } from '@/src/hooks/useAccount';
import { useAuthStore } from '@/src/store/useAuthStore';
import { describeUserAgent } from '@/src/lib/userAgent';
import { ApproveDeviceDialog } from './ApproveDeviceDialog';

/** "Chrome · Windows 10/11" from the stored User-Agent; null when nothing is recognised. */
function deviceLabel(ua: string | null): string | null {
    const { browser, os } = describeUserAgent(ua);
    if (!browser && !os) return null;
    return [browser, os].filter(Boolean).join(' · ');
}

/** Devices that hold this account's keys: approve a new one, forget any of them. */
export function DevicesList() {
    const t = useTranslations('devices');
    const account = useAccount();
    const logout = useAuthStore((s) => s.logout);
    const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
    const [error, setError] = useState(false);
    const [busyId, setBusyId] = useState<number | null>(null);
    const [approving, setApproving] = useState(false);
    const [confirmForget, setConfirmForget] = useState(false);
    const [confirmId, setConfirmId] = useState<number | null>(null);
    const thisDeviceId = account.state.kind === 'ready' ? account.state.device.deviceId : null;
    const { listDevices } = account;

    const load = useCallback(() => {
        setError(false);
        listDevices().then(setDevices, () => setError(true));
    }, [listDevices]);

    useEffect(() => { load(); }, [load]);

    const forget = async (id: number) => {
        setConfirmId(null);
        setBusyId(id);
        await account.forgetOtherDevice(id).catch(() => setError(true));
        setBusyId(null);
        load();
    };

    const forgetThis = async () => {
        await account.forgetThisDevice().catch(() => undefined);
        logout();
        window.location.assign('/auth/login');
    };

    return (
        <div className="mb-6">
            <p className="px-4 pb-1.5 text-[13px] text-gray-500 dark:text-white/40">{t('title')}</p>
            <div className="rounded-2xl overflow-hidden bg-white dark:bg-white/[0.05] divide-y divide-black/[0.05] dark:divide-white/[0.05]">
                {devices === null && !error && <div className="p-4"><Loader2 size={16} className="animate-spin" /></div>}
                {error && <p className="p-4 text-[13px] text-red-500">{t('load_error')}</p>}
                {devices?.map((d) => (
                    <div key={d.id} className="flex items-center gap-3 px-4 py-3">
                        <Laptop size={18} className="shrink-0 text-gray-400 dark:text-white/40" />
                        <div className="min-w-0 flex-1">
                            <p className="text-[14px] text-gray-900 dark:text-white/90 truncate">
                                {deviceLabel(d.deviceName) ?? t('unnamed')}
                            </p>
                            <p className="text-[12px] text-gray-400 dark:text-white/35">
                                {d.id === thisDeviceId ? t('this_device') : t('last_seen', { date: new Date(d.lastSeenAt).toLocaleString() })}
                            </p>
                            {d.id !== thisDeviceId && confirmId === d.id && (
                                <p className="mt-1 text-[12px] text-gray-600 dark:text-white/60">{t('forget_confirm')}</p>
                            )}
                        </div>
                        {d.id !== thisDeviceId && confirmId === d.id && (
                            <div className="flex items-center gap-1.5">
                                <button onClick={() => setConfirmId(null)}
                                        className="px-2.5 py-1.5 rounded-lg text-[12px] bg-gray-100 dark:bg-white/[0.07] text-gray-700 dark:text-white/70 cursor-pointer">
                                    {t('cancel')}
                                </button>
                                <button onClick={() => forget(d.id)}
                                        className="px-2.5 py-1.5 rounded-lg text-[12px] font-semibold bg-red-500 text-white cursor-pointer">
                                    {t('forget')}
                                </button>
                            </div>
                        )}
                        {d.id !== thisDeviceId && confirmId !== d.id && (
                            <button onClick={() => setConfirmId(d.id)} disabled={busyId === d.id} aria-label={t('forget')}
                                    className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-40 cursor-pointer">
                                {busyId === d.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                            </button>
                        )}
                    </div>
                ))}
                <button onClick={() => setApproving(true)}
                        className="w-full flex items-center gap-3 px-4 py-3 text-[14px] text-violet-600 dark:text-violet-400 cursor-pointer text-left">
                    <ShieldPlus size={17} /> {t('approve_new')}
                </button>
                {confirmForget ? (
                    <div className="px-4 py-3 space-y-2">
                        <p className="text-[13px] text-gray-600 dark:text-white/60">{t('forget_this_confirm')}</p>
                        <div className="flex gap-2">
                            <button onClick={() => setConfirmForget(false)}
                                    className="flex-1 py-2 rounded-xl text-[13px] bg-gray-100 dark:bg-white/[0.07] text-gray-700 dark:text-white/70 cursor-pointer">
                                {t('cancel')}
                            </button>
                            <button onClick={forgetThis}
                                    className="flex-1 py-2 rounded-xl text-[13px] font-semibold bg-red-500 text-white cursor-pointer">
                                {t('forget_this')}
                            </button>
                        </div>
                    </div>
                ) : (
                    <button onClick={() => setConfirmForget(true)}
                            className="w-full flex items-center gap-3 px-4 py-3 text-[14px] text-red-500 cursor-pointer text-left">
                        <LogOut size={17} /> {t('forget_this')}
                    </button>
                )}
            </div>
            <p className="px-4 pt-1.5 text-[12px] text-gray-400 dark:text-white/30">{t('forget_hint')}</p>
            {approving && (
                <BodyPortal>
                    <ApproveDeviceDialog onApprove={account.approveDevice} listPending={account.listPendingApprovals}
                                         onClose={() => setApproving(false)} />
                </BodyPortal>
            )}
        </div>
    );
}
