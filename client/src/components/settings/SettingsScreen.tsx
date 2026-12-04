'use client';

import { useState, useCallback, useEffect } from 'react';
import type { User } from '@/src/types/auth.types';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useInstantNav } from '@/src/components/shell/instantNav';
import { useAuthStore } from '@/src/store/useAuthStore';
import { AppearanceScreen } from '@/src/components/settings/AppearanceScreen';
import { Avatar } from '@/src/components/chat/Avatar';
import { LanguageSwitcher } from '@/src/components/ui/LanguageSwitcher';
import api from '@/src/lib/axios';
import {
    ArrowLeft, Bell, Lock, UserCircle, Palette,
    ChevronRight, Check, Eye, EyeOff, Loader2, Languages,
    Monitor, Smartphone, Laptop, Globe,
    LogOut, AlertTriangle, X, Wifi, Clock, MapPin,
    ShieldCheck, KeyRound, Camera, Bug, BellOff, BellRing, Info, } from 'lucide-react';
import { AvatarCropModal } from '@/src/components/chat/AvatarCropModal';
import { BodyPortal } from '@/src/components/ui/BodyPortal';
import { ReportButton } from '@/src/components/chat/ReportModal';
import { useHeaderSlot } from '@/src/components/shell/DesktopPanel';
import type { SettingsSection } from '@/src/lib/ui/navState';
import { TwoFactorSection } from '@/src/components/settings/TwoFactorSection';
import { DevicesList } from '@/src/components/settings/DevicesList';
import { describeUserAgent } from '@/src/lib/userAgent';
import { RecoveryKeySection } from '@/src/components/settings/RecoveryKeySection';
import { getApiErrorMessage } from '@/src/lib/errors';

// ── Types ──────────────────────────────────────────────────────────────────

type SectionId = SettingsSection;

/** Message key under settings.sections for each section title. */
const SECTION_KEYS: Record<SectionId, string> = {
    status: 'status', appearance: 'appearance', notifications: 'notifications', security: 'security',
    '2fa': 'two_fa', devices: 'devices', account: 'account',
};

interface Session {
    id: number;
    userAgent: string | null;
    ipAddress: string | null;
    createdAt: string;
    expiresAt: string;
    isCurrent?: boolean;
    location?: string | null;
}

// ── Device / session helpers ───────────────────────────────────────────────

function DeviceIcon({ ua, size = 16 }: { ua: string | null; size?: number }) {
    const s = (ua ?? '').toLowerCase();
    if (/iphone|android|mobile/i.test(s)) return <Smartphone size={size} />;
    if (/ipad|tablet/i.test(s))           return <Laptop     size={size} />;
    return <Monitor size={size} />;
}

function parseUA(ua: string | null): { browser: string; os: string } {
    if (!ua) return { browser: 'Невідомий браузер', os: 'Невідома ОС' };
    const { browser, os } = describeUserAgent(ua);
    return { browser: browser ?? 'Браузер', os: os ?? 'ОС' };
}

function formatSessionDate(dateStr: string): string {
    const d   = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    if (diff < 60_000)      return 'щойно';
    if (diff < 3_600_000)   return `${Math.floor(diff / 60_000)} хв тому`;
    if (diff < 86_400_000)  return `сьогодні о ${d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}`;
    if (diff < 172_800_000) return `вчора о ${d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}`;
    return d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
}

// ── UI Primitives ──────────────────────────────────────────────────────────

function IconBadge({ children, className }: { children: React.ReactNode; className: string }) {
    return (
        <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 text-white shadow-sm ${className}`}>
            {children}
        </div>
    );
}

function SettingsRow({
    icon, label, subtitle, onClick, rightElement, danger = false,
}: {
    icon?: React.ReactNode;
    label: string;
    subtitle?: string;
    onClick?: () => void;
    rightElement?: React.ReactNode;
    danger?: boolean;
}) {
    const Tag = onClick ? 'button' : 'div';
    return (
        <Tag
            {...(onClick ? { onClick } : {})}
            className="w-full flex items-center gap-3.5 px-4 py-3
                hover:bg-black/[0.035] dark:hover:bg-white/[0.045]
                active:bg-black/[0.06] dark:active:bg-white/[0.07]
                transition-colors duration-150 text-left cursor-pointer"
        >
            {icon}
            <div className="flex-1 min-w-0">
                <span className={`text-[15px] leading-tight block
                    ${danger ? 'text-red-500' : 'text-gray-900 dark:text-white/90'}`}>
                    {label}
                </span>
                {subtitle && (
                    <span className="text-[13px] text-gray-400 dark:text-white/35 block mt-0.5 leading-tight">
                        {subtitle}
                    </span>
                )}
            </div>
            {rightElement !== undefined
                ? rightElement
                : onClick && <ChevronRight size={16} className="text-gray-300 dark:text-white/20 shrink-0" />
            }
        </Tag>
    );
}

function SettingsGroup({ label, children }: { label?: string; children: React.ReactNode }) {
    return (
        <div className="space-y-1.5">
            {label && (
                <p className="px-1 text-[12.5px] font-medium uppercase tracking-wider
                    text-gray-400 dark:text-white/30">
                    {label}
                </p>
            )}
            <div className="bg-white dark:bg-white/[0.04] rounded-2xl overflow-hidden
                border border-black/[0.06] dark:border-white/[0.06]
                divide-y divide-black/[0.05] dark:divide-white/[0.05]">
                {children}
            </div>
        </div>
    );
}

function ComingSoonBadge() {
    return (
        <span className="text-[11px] font-semibold uppercase tracking-wide
            text-gray-400 dark:text-white/25
            bg-gray-100 dark:bg-white/[0.06] px-2 py-1 rounded-md">
            Незабаром
        </span>
    );
}

// ── Section header (sub-page) ──────────────────────────────────────────────

function SubHeader({ title, onBack }: { title: string; onBack: () => void }) {
    const t = useTranslations('chatHeader');
    return (
        <header className="sticky top-0 z-10 h-14 flex items-center gap-1 px-2 glass" style={{ borderWidth: '0 0 1px 0' }}>
            <button onClick={onBack} aria-label={t('back')}
                    className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center cursor-pointer hover:bg-white/5"
                    style={{ color: 'var(--text-1)' }}>
                <ArrowLeft size={20} aria-hidden="true" />
            </button>
            <h1 className="flex-1 min-w-0 truncate font-semibold text-[17px]" style={{ color: 'var(--text-1)' }}>
                {title}
            </h1>
        </header>
    );
}

// ── SETTINGS SCREEN (inside the app shell) ─────────────────────────────────

export interface SettingsScreenProps {
    section: SettingsSection | null;
    onOpenSection: (s: SettingsSection) => void;
    onBack: () => void;
    onLogout: () => void;
    pushPermission?: string;
    onTogglePush?: () => void;
}

export function SettingsScreen({ section, onOpenSection, onBack, onLogout, pushPermission, onTogglePush }: SettingsScreenProps) {
    const { user } = useAuthStore();
    const tSections = useTranslations('settings.sections');
    // A Back the browser already animated (iOS swipe) changes screens without our slide.
    const instant = useInstantNav();
    // Keep the last section mounted while it slides out after Back.
    const [displaySection, setDisplaySection] = useState<SectionId | null>(section);
    if (section !== null && section !== displaySection) setDisplaySection(section);
    if (section === null && instant && displaySection !== null) setDisplaySection(null);
    const isOpen = section !== null;
    const slide = instant ? 'none' : undefined;

    return (
        <div className="relative flex-1 min-h-0 overflow-hidden" style={{ background: 'var(--bg-surface)' }}>
            {/* ── Main list panel ── */}
            <div
                className="absolute inset-0 overflow-y-auto custom-scrollbar"
                inert={isOpen}
                style={{
                    transform:  isOpen ? 'translateX(-28%)' : 'translateX(0)',
                    opacity:    isOpen ? 0.4 : 1,
                    transition: slide ?? 'transform 320ms cubic-bezier(0.4,0,0.2,1), opacity 320ms ease',
                    willChange: 'transform, opacity',
                }}
            >
                <MainPanel user={user} onNavigate={onOpenSection} onLogout={onLogout}
                           pushPermission={pushPermission} onTogglePush={onTogglePush} />
            </div>

            {/* ── Sub-section panel ── */}
            <div
                className="absolute inset-0 overflow-y-auto custom-scrollbar"
                inert={!isOpen}
                style={{
                    transform:  isOpen ? 'translateX(0)' : 'translateX(100%)',
                    transition: slide ?? 'transform 320ms cubic-bezier(0.4,0,0.2,1)',
                    willChange: 'transform',
                    background: 'var(--bg-surface)',
                }}
                onTransitionEnd={e => { if (e.target === e.currentTarget && !isOpen) setDisplaySection(null); }}
            >
                {displaySection && (
                    <div className="min-h-full">
                        <SubHeader title={tSections(SECTION_KEYS[displaySection])} onBack={onBack} />
                        <div className="px-4 py-5 pb-28 space-y-5 max-w-2xl mx-auto">
                            <SectionContent section={displaySection} />
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

// ── Main panel content ─────────────────────────────────────────────────────

function MainPanel({
    user,
    onNavigate,
    onLogout,
    pushPermission,
    onTogglePush,
}: {
    user: User | null;
    onNavigate: (s: SectionId) => void;
    onLogout: () => void;
    pushPermission?: string;
    onTogglePush?: () => void;
}) {
    const t = useTranslations('settings.actions');
    const tSections = useTranslations('settings.sections');
    const router = useRouter();
    const slot = useHeaderSlot();
    const { setAuth, accessToken } = useAuthStore();
    const [showCrop, setShowCrop] = useState(false);
    const [confirmLogout, setConfirmLogout] = useState(false);

    const saveAvatar = async (blob: Blob) => {
        const fd = new FormData(); fd.append('avatar', blob, 'avatar.jpg');
        const res = await api.post<{ avatarUrl: string }>('/users/avatar', fd);
        if (user && accessToken) setAuth({ ...user, avatarUrl: res.data.avatarUrl }, accessToken);
        setShowCrop(false);
    };

    const pushGranted = pushPermission === 'granted';
    const pushDenied = pushPermission === 'denied';

    return (
        <div className="min-h-full">
            {/* Header */}
            <header className="sticky top-0 z-10 h-14 flex items-center gap-2 px-3 glass" style={{ borderWidth: '0 0 1px 0' }}>
                {slot}
                <h1 className="flex-1 font-semibold text-[17px] text-center md:text-left" style={{ color: 'var(--text-1)' }}>
                    {t('title')}
                </h1>
            </header>

            <div className="px-4 pt-6 pb-28 space-y-6 max-w-2xl mx-auto">

                {/* Profile card */}
                {user && (
                    <div className="flex flex-col items-center text-center pt-2 pb-2 space-y-3">
                        <button type="button" className="relative cursor-pointer group" onClick={() => setShowCrop(true)} aria-label={t('avatar')}>
                            <Avatar user={user} size="xl" />
                            <span className="absolute inset-0 rounded-full flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Camera size={20} className="text-white" />
                            </span>
                            {user.statusEmoji && (
                                <span className="absolute -bottom-1 -right-1 w-8 h-8
                                    bg-white dark:bg-white/[0.04] rounded-full
                                    flex items-center justify-center text-lg
                                    border-2 border-gray-100 dark:border-[#0b0b13] shadow-sm">
                                    {user.statusEmoji}
                                </span>
                            )}
                        </button>
                        <div>
                            <h2 className="text-[21px] font-bold text-gray-900 dark:text-white leading-tight">
                                {user.nickname}
                            </h2>
                            <p className="text-[14px] text-gray-400 dark:text-white/35 mt-0.5">
                                {user.email}
                            </p>
                        </div>
                    </div>
                )}

                {/* Group 1: personalisation */}
                <SettingsGroup>
                    <SettingsRow
                        icon={<IconBadge className="bg-amber-400">
                            <span className="text-base leading-none">{user?.statusEmoji || '😶'}</span>
                        </IconBadge>}
                        label={tSections('status')}
                        subtitle={user?.statusEmoji ? `Поточний: ${user.statusEmoji}` : 'Не встановлено'}
                        onClick={() => onNavigate('status')}
                    />
                    <SettingsRow
                        icon={<IconBadge className="bg-gradient-to-br from-violet-500 to-fuchsia-500">
                            <Palette size={17} />
                        </IconBadge>}
                        label={tSections('appearance')}
                        onClick={() => onNavigate('appearance')}
                    />
                    <SettingsRow
                        icon={<IconBadge className="bg-red-500"><Bell size={17} /></IconBadge>}
                        label={tSections('notifications')}
                        subtitle="Незабаром"
                        onClick={() => onNavigate('notifications')}
                    />
                </SettingsGroup>

                {/* Group 2: security */}
                <SettingsGroup>
                    <SettingsRow
                        icon={<IconBadge className="bg-blue-500"><Lock size={17} /></IconBadge>}
                        label={tSections('security')}
                        subtitle="Пароль, код відновлення"
                        onClick={() => onNavigate('security')}
                    />
                    <SettingsRow
                        icon={<IconBadge className="bg-cyan-500"><ShieldCheck size={17} /></IconBadge>}
                        label={tSections('two_fa')}
                        onClick={() => onNavigate('2fa')}
                    />
                    <SettingsRow
                        icon={<IconBadge className="bg-emerald-500"><Monitor size={17} /></IconBadge>}
                        label={tSections('devices')}
                        subtitle="Пристрої з ключами та активні сесії"
                        onClick={() => onNavigate('devices')}
                    />
                </SettingsGroup>

                {/* Group 3: account */}
                <SettingsGroup>
                    <SettingsRow
                        icon={<IconBadge className="bg-slate-500"><UserCircle size={17} /></IconBadge>}
                        label={tSections('account')}
                        onClick={() => onNavigate('account')}
                    />
                    <SettingsRow
                        icon={<IconBadge className="bg-indigo-500"><Info size={17} /></IconBadge>}
                        label={t('about')}
                        onClick={() => router.push('/about')}
                    />
                </SettingsGroup>

                {/* Group 4: actions moved here from the old sidebar */}
                <SettingsGroup>
                    <SettingsRow
                        icon={<IconBadge className="bg-violet-500"><Camera size={17} /></IconBadge>}
                        label={t('avatar')}
                        onClick={() => setShowCrop(true)}
                    />
                    {onTogglePush && (
                        <SettingsRow
                            icon={<IconBadge className="bg-rose-500">{pushDenied ? <BellOff size={17} /> : pushGranted ? <BellRing size={17} /> : <Bell size={17} />}</IconBadge>}
                            label={t('push')}
                            subtitle={pushDenied ? t('push_blocked') : pushGranted ? t('push_on') : t('push_off')}
                            onClick={pushDenied || pushGranted ? undefined : onTogglePush}
                        />
                    )}
                    <ReportButton renderTrigger={open => (
                        <SettingsRow
                            icon={<IconBadge className="bg-amber-500"><Bug size={17} /></IconBadge>}
                            label={t('report')}
                            onClick={open}
                        />
                    )} />
                    <SettingsRow
                        icon={<IconBadge className="bg-red-500"><LogOut size={17} /></IconBadge>}
                        label={t('logout')}
                        danger
                        onClick={() => setConfirmLogout(true)}
                    />
                </SettingsGroup>

                <p className="text-center text-[12px] pt-2" style={{ color: 'var(--text-3)' }}>
                    Vesper · v1.0.0
                </p>
            </div>

            {showCrop && <BodyPortal><AvatarCropModal onClose={() => setShowCrop(false)} onSave={saveAvatar} /></BodyPortal>}
            {confirmLogout && (
                <BodyPortal><ConfirmLogout onCancel={() => setConfirmLogout(false)} onConfirm={() => { setConfirmLogout(false); onLogout(); }} /></BodyPortal>
            )}
        </div>
    );
}

function ConfirmLogout({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
    const t = useTranslations('settings.actions');
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-xs rounded-2xl overflow-hidden modal-enter px-6 py-5 text-center"
                 style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-md)' }}>
                <h3 className="text-[16px] font-semibold mb-1" style={{ color: 'var(--text-1)' }}>{t('logout_title')}</h3>
                <p className="text-[13px] mb-5" style={{ color: 'var(--text-3)' }}>{t('logout_body')}</p>
                <div className="flex gap-2">
                    <button type="button" onClick={onCancel} className="flex-1 py-2.5 rounded-xl text-[14px] cursor-pointer"
                            style={{ background: 'rgba(255,255,255,0.06)', color: 'var(--text-2)' }}>{t('cancel')}</button>
                    <button type="button" onClick={onConfirm} className="flex-1 py-2.5 rounded-xl text-[14px] font-semibold cursor-pointer text-white"
                            style={{ background: 'var(--red)' }}>{t('logout')}</button>
                </div>
            </div>
        </div>
    );
}

// ── Section content router ─────────────────────────────────────────────────

function SectionContent({ section }: { section: SectionId }) {
    switch (section) {
        case 'status':        return <StatusSection />;
        case 'appearance':    return <AppearanceSection />;
        case 'notifications': return <NotificationsSection />;
        case 'security':      return <SecuritySection />;
        case '2fa':           return <TwoFASection />;
        case 'devices':       return <DevicesSection />;
        case 'account':       return <AccountSection />;
    }
}

// ── STATUS ─────────────────────────────────────────────────────────────────

function StatusSection() {
    return (
        <SettingsGroup label="Статус профілю">
            <div className="p-4">
                <EmojiStatusForm />
            </div>
        </SettingsGroup>
    );
}

// ── APPEARANCE ─────────────────────────────────────────────────────────────

function AppearanceSection() {
    const t = useTranslations('appearance');
    const tSettings = useTranslations('settings');
    const locale = useLocale();

    return (
        <>
            <SettingsGroup label={t('title')}>
                <AppearanceScreen />
            </SettingsGroup>

            <SettingsGroup label={tSettings('language.title')}>
                <div className="px-4 py-3.5 flex items-center justify-between">
                    <div>
                        <p className="text-[15px] text-gray-900 dark:text-white/90">{tSettings('language.label')}</p>
                        <p className="text-[13px] text-gray-400 dark:text-white/35 mt-0.5">
                            {locale === 'uk' ? 'Українська' : 'English'}
                        </p>
                    </div>
                    <LanguageSwitcher
                        currentLocale={locale}
                        className="px-3 py-1.5 text-sm font-medium
                            bg-gray-100 dark:bg-white/[0.08]
                            text-gray-700 dark:text-white/70
                            rounded-lg hover:bg-gray-200 dark:hover:bg-white/[0.12]
                            transition-colors"
                    />
                </div>
            </SettingsGroup>
        </>
    );
}

// ── NOTIFICATIONS ──────────────────────────────────────────────────────────

function NotificationsSection() {
    return (
        <SettingsGroup>
            <SettingsRow label="Push-сповіщення" rightElement={<ComingSoonBadge />} />
            <SettingsRow label="Звуки повідомлень" rightElement={<ComingSoonBadge />} />
            <SettingsRow label="Не турбувати" rightElement={<ComingSoonBadge />} />
        </SettingsGroup>
    );
}

// ── SECURITY ───────────────────────────────────────────────────────────────

function SecuritySection() {
    const [passwordOpen, setPasswordOpen] = useState(false);

    return (
        <>
            <SettingsGroup label="Пароль">
                {/* Accordion row */}
                <button
                    onClick={() => setPasswordOpen(v => !v)}
                    className="w-full flex items-center gap-3.5 px-4 py-3
                        hover:bg-black/[0.035] dark:hover:bg-white/[0.045]
                        transition-colors duration-150 text-left"
                >
                    <IconBadge className="bg-blue-500"><KeyRound size={17} /></IconBadge>
                    <span className="flex-1 text-[15px] text-gray-900 dark:text-white/90">
                        Змінити пароль
                    </span>
                    <ChevronRight
                        size={16}
                        className="text-gray-300 dark:text-white/20 shrink-0 transition-transform duration-200"
                        style={{ transform: passwordOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}
                    />
                </button>

                {/* Animated accordion body */}
                <div style={{
                    display: 'grid',
                    gridTemplateRows: passwordOpen ? '1fr' : '0fr',
                    transition: 'grid-template-rows 320ms cubic-bezier(0.4,0,0.2,1)',
                }}>
                    <div className="overflow-hidden">
                        <div className="border-t border-black/[0.05] dark:border-white/[0.05]">
                            <ChangePasswordForm />
                        </div>
                    </div>
                </div>
            </SettingsGroup>

            <RecoveryKeySection />
        </>
    );
}

// ── 2FA ────────────────────────────────────────────────────────────────────

function TwoFASection() {
    return (
        <SettingsGroup>
            <TwoFactorSection />
        </SettingsGroup>
    );
}

// ── DEVICES ────────────────────────────────────────────────────────────────

function DevicesSection() {
    return (
        <>
            <DevicesList />
            <ActiveDevicesSection />
        </>
    );
}

// ── ACCOUNT ────────────────────────────────────────────────────────────────

function AccountSection() {
    const [showDeleteModal, setShowDeleteModal] = useState(false);

    return (
        <>
            <SettingsGroup>
                <SettingsRow label="Змінити нікнейм"         rightElement={<ComingSoonBadge />} />
                <SettingsRow label="Email та підтвердження"  rightElement={<ComingSoonBadge />} />
            </SettingsGroup>

            <SettingsGroup>
                <SettingsRow
                    label="Видалити акаунт"
                    subtitle="Незворотна дія — всі дані буде стерто"
                    danger
                    onClick={() => setShowDeleteModal(true)}
                    rightElement={null}
                />
            </SettingsGroup>

            {showDeleteModal && <BodyPortal><DeleteAccountModal onClose={() => setShowDeleteModal(false)} /></BodyPortal>}
        </>
    );
}

// ── ACTIVE DEVICES SECTION ─────────────────────────────────────────────────

function ActiveDevicesSection() {
    const [sessions,       setSessions]       = useState<Session[]>([]);
    const [loading,        setLoading]        = useState(true);
    const [terminatingId,  setTerminatingId]  = useState<number | null>(null);
    const [terminatingAll, setTerminatingAll] = useState(false);
    const [error,          setError]          = useState('');
    const router = useRouter();

    const fetchSessions = useCallback(async () => {
        setLoading(true); setError('');
        try {
            const res = await api.get<Session[]>('/auth/sessions');
            const sorted = [...res.data].sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
            );
            // The server marks the caller's own session (by the token's sid).
            setSessions(sorted);
        } catch { setError('Не вдалося завантажити сесії'); }
        finally { setLoading(false); }
    }, []);

    useEffect(() => { fetchSessions(); }, [fetchSessions]);

    const terminateSession = async (id: number) => {
        setTerminatingId(id);
        try {
            await api.delete(`/auth/sessions/${id}`);
            setSessions(prev => prev.filter(s => s.id !== id));
        } catch { setError('Не вдалося завершити сесію'); }
        finally { setTerminatingId(null); }
    };

    const terminateAll = async () => {
        setTerminatingAll(true);
        try {
            await api.post('/auth/logout-all');
            useAuthStore.getState().logout();
            localStorage.removeItem('auth-storage');
            window.location.assign('/auth/login');
        } catch { setError('Не вдалося завершити всі сесії'); setTerminatingAll(false); }
    };

    if (loading) {
        return (
            <SettingsGroup>
                {[1, 2].map(i => (
                    <div key={i} className="flex items-center gap-3 px-4 py-3 animate-pulse">
                        <div className="w-9 h-9 rounded-[10px] bg-gray-200 dark:bg-white/10 shrink-0" />
                        <div className="flex-1 space-y-2">
                            <div className="h-2.5 bg-gray-200 dark:bg-white/10 rounded-full w-1/2" />
                            <div className="h-2   bg-gray-200 dark:bg-white/10 rounded-full w-1/3" />
                        </div>
                    </div>
                ))}
            </SettingsGroup>
        );
    }

    const currentSession = sessions.find(s => s.isCurrent);
    const otherSessions  = sessions.filter(s => !s.isCurrent);

    return (
        <>
            {error && (
                <p className="text-[13px] text-red-500 px-1">{error}</p>
            )}

            {/* Current device */}
            {currentSession && (
                <SettingsGroup label="Поточний пристрій">
                    <div className="px-4 py-3">
                        <SessionRow session={currentSession} isCurrent />
                    </div>
                </SettingsGroup>
            )}

            {/* Other sessions */}
            {otherSessions.length > 0 && (
                <SettingsGroup
                    label={`Інші сесії · ${otherSessions.length}`}
                >
                    {/* Terminate all button */}
                    <div className="px-4 py-2 flex justify-end border-b border-black/[0.05] dark:border-white/[0.05]">
                        <button
                            onClick={terminateAll}
                            disabled={terminatingAll}
                            className="text-[13px] font-medium text-red-500 hover:text-red-600
                                disabled:opacity-50 transition-colors"
                        >
                            {terminatingAll ? 'Завершення...' : 'Завершити всі'}
                        </button>
                    </div>

                    {otherSessions.map(session => (
                        <div key={session.id}
                            className="flex items-center gap-3 px-4 py-3 group
                                hover:bg-black/[0.03] dark:hover:bg-white/[0.04]
                                transition-colors duration-150">
                            <div className="flex-1 min-w-0">
                                <SessionRow session={session} />
                            </div>
                            <button
                                onClick={() => terminateSession(session.id)}
                                disabled={terminatingId === session.id}
                                className="shrink-0 p-2 rounded-full
                                    text-gray-300 dark:text-white/20
                                    hover:text-red-500 dark:hover:text-red-400
                                    hover:bg-red-50 dark:hover:bg-red-500/10
                                    opacity-0 group-hover:opacity-100
                                    transition-all duration-150"
                            >
                                {terminatingId === session.id
                                    ? <Loader2 size={16} className="animate-spin" />
                                    : <LogOut size={16} />
                                }
                            </button>
                        </div>
                    ))}
                </SettingsGroup>
            )}

        </>
    );
}

function SessionRow({ session, isCurrent }: { session: Session & { location?: string | null }; isCurrent?: boolean }) {
    const { browser, os } = parseUA(session.userAgent);
    return (
        <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0
                ${isCurrent
                    ? 'bg-violet-100 dark:bg-violet-500/20 text-violet-600 dark:text-violet-400'
                    : 'bg-gray-100 dark:bg-white/[0.08] text-gray-400 dark:text-white/40'}`}>
                <DeviceIcon ua={session.userAgent} size={19} />
            </div>
            <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-gray-900 dark:text-white/90 truncate">
                    {browser} · {os}
                </p>
                <div className="flex items-center gap-1.5 mt-0.5 text-[12px] text-gray-400 dark:text-white/35 flex-wrap">
                    {session.location ? (
                        <span className="flex items-center gap-1">
                            <MapPin size={10} className="shrink-0" /> {session.location}
                        </span>
                    ) : session.ipAddress ? (
                        <span className="font-mono text-[11px]">{session.ipAddress}</span>
                    ) : null}
                    <span>·</span>
                    <span className="flex items-center gap-1">
                        <Clock size={10} /> {formatSessionDate(session.createdAt)}
                    </span>
                </div>
            </div>
        </div>
    );
}

// ── CHANGE PASSWORD FORM ───────────────────────────────────────────────────

function ChangePasswordForm() {
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword,     setNewPassword]     = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showCurrent, setShowCurrent] = useState(false);
    const [showNew,     setShowNew]     = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error,   setError]   = useState('');

    const validate = () => {
        if (!currentPassword)                return 'Введіть поточний пароль';
        if (newPassword.length < 6)          return 'Новий пароль — мінімум 6 символів';
        if (newPassword !== confirmPassword) return 'Паролі не збігаються';
        if (newPassword === currentPassword) return 'Новий пароль має відрізнятись від поточного';
        return '';
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const err = validate();
        if (err) { setError(err); return; }
        setLoading(true); setError(''); setSuccess(false);
        try {
            await api.patch('/auth/password', { currentPassword, newPassword });
            setSuccess(true);
            setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
            setTimeout(() => setSuccess(false), 4000);
        } catch (e: unknown) {
            const msg = getApiErrorMessage(e);
            setError(Array.isArray(msg) ? msg[0] : (msg ?? 'Помилка зміни пароля'));
        } finally { setLoading(false); }
    };

    return (
        <form onSubmit={handleSubmit} className="p-4 space-y-3">
            <PasswordInput label="Поточний пароль"     value={currentPassword} onChange={setCurrentPassword} show={showCurrent} onToggle={() => setShowCurrent(v => !v)} placeholder="••••••••" />
            <PasswordInput label="Новий пароль"         value={newPassword}     onChange={setNewPassword}     show={showNew}     onToggle={() => setShowNew(v => !v)}     placeholder="Мінімум 6 символів" />
            {newPassword && <PasswordStrength password={newPassword} />}
            <PasswordInput label="Підтвердження"        value={confirmPassword} onChange={setConfirmPassword} show={showConfirm} onToggle={() => setShowConfirm(v => !v)} placeholder="Повторіть новий пароль"
                isError={!!confirmPassword && confirmPassword !== newPassword} />

            {error   && <p className="text-[13px] text-red-500 bg-red-50 dark:bg-red-500/10 px-3 py-2 rounded-xl">{error}</p>}
            {success && (
                <div className="flex items-center gap-2 text-[13px] text-emerald-600 dark:text-emerald-400
                    bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 rounded-xl">
                    <Check size={14} /> Пароль успішно змінено
                </div>
            )}

            <button
                type="submit"
                disabled={loading || !currentPassword || !newPassword || !confirmPassword}
                className="w-full py-2.5 rounded-xl
                    bg-violet-500 hover:bg-violet-600 active:bg-violet-700
                    disabled:opacity-40 disabled:cursor-not-allowed
                    text-white text-[14px] font-medium
                    flex items-center justify-center gap-2
                    transition-colors duration-150"
            >
                {loading ? <Loader2 size={16} className="animate-spin" /> : 'Змінити пароль'}
            </button>
        </form>
    );
}

function PasswordInput({ label, value, onChange, show, onToggle, placeholder, isError }: {
    label: string; value: string; onChange: (v: string) => void;
    show: boolean; onToggle: () => void; placeholder: string; isError?: boolean;
}) {
    return (
        <div className="relative">
            <input
                type={show ? 'text' : 'password'}
                value={value}
                onChange={e => onChange(e.target.value)}
                placeholder={placeholder}
                className={`w-full px-4 py-2.5 pr-10 rounded-xl text-[14px] outline-none
                    transition-all duration-150
                    bg-gray-50 dark:bg-white/[0.06]
                    text-gray-900 dark:text-white/90
                    placeholder:text-gray-300 dark:placeholder:text-white/20
                    border border-transparent
                    ${isError
                        ? 'focus:border-red-400 bg-red-50/50 dark:bg-red-500/10'
                        : 'focus:border-violet-400 dark:focus:border-violet-500'}`}
            />
            <button
                type="button"
                onClick={onToggle}
                className="absolute right-3 top-1/2 -translate-y-1/2
                    text-gray-300 dark:text-white/25
                    hover:text-gray-500 dark:hover:text-white/50
                    transition-colors"
            >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
        </div>
    );
}

function PasswordStrength({ password }: { password: string }) {
    const score = [
        password.length >= 8,
        /[A-Z]/.test(password),
        /[0-9]/.test(password),
        /[^A-Za-z0-9]/.test(password),
    ].filter(Boolean).length;

    const levels = [
        { label: 'Дуже слабкий', color: 'bg-red-500',    text: 'text-red-500' },
        { label: 'Слабкий',      color: 'bg-orange-400', text: 'text-orange-500' },
        { label: 'Середній',     color: 'bg-yellow-400', text: 'text-yellow-600 dark:text-yellow-400' },
        { label: 'Сильний',      color: 'bg-emerald-400', text: 'text-emerald-600 dark:text-emerald-400' },
        { label: 'Надійний',     color: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400' },
    ];
    const level = levels[score] ?? levels[0];

    return (
        <div className="space-y-1.5 px-0.5">
            <div className="flex gap-1.5">
                {[0,1,2,3].map(i => (
                    <div key={i}
                        className={`h-1 flex-1 rounded-full transition-all duration-300
                            ${i < score ? level.color : 'bg-gray-200 dark:bg-white/10'}`}
                    />
                ))}
            </div>
            <p className={`text-[11px] font-medium ${level.text}`}>{level.label}</p>
        </div>
    );
}

// ── EMOJI STATUS FORM ──────────────────────────────────────────────────────

function EmojiStatusForm() {
    const { user, accessToken } = useAuthStore();
    const setAuth = useAuthStore(s => s.setAuth);
    const [selected, setSelected] = useState<string>(user?.statusEmoji ?? '');
    const [saving,   setSaving]   = useState(false);

    const EMOJIS = ['', '😊','🔥','💤','🎮','✈️','🤒','📚','🎵','🍕','🔕','💼','🏋️','🎉','❤️','⚡'];

    const save = async (emoji: string) => {
        setSaving(true);
        try {
            await api.patch('/users/status', { emoji: emoji || null });
            if (user && accessToken) setAuth({ ...user, statusEmoji: emoji || null }, accessToken);
            setSelected(emoji);
        } finally { setSaving(false); }
    };

    return (
        <div className="grid grid-cols-8 gap-2">
            {EMOJIS.map(e => (
                <button
                    key={e || 'none'}
                    onClick={() => save(e)}
                    disabled={saving}
                    className={`aspect-square flex items-center justify-center rounded-xl text-xl
                        transition-all duration-150 active:scale-90
                        ${selected === e
                            ? 'bg-violet-100 dark:bg-violet-500/25 ring-2 ring-violet-400 scale-110 shadow-sm'
                            : 'hover:bg-gray-100 dark:hover:bg-white/[0.07] bg-gray-50 dark:bg-white/[0.04]'}`}
                >
                    {e || <span className="text-[9px] font-semibold text-gray-400 dark:text-white/25">OFF</span>}
                </button>
            ))}
        </div>
    );
}

// ── MODALS ─────────────────────────────────────────────────────────────────

function DeleteAccountModal({ onClose }: { onClose: () => void }) {
    const [step,           setStep]           = useState<1 | 2>(1);
    const [password,       setPassword]       = useState('');
    const [showPass,       setShowPass]       = useState(false);
    const [loading,        setLoading]        = useState(false);
    const [error,          setError]          = useState('');
    const [twoFAEnabled,   setTwoFAEnabled]   = useState(false);
    const [twoFACode,      setTwoFACode]      = useState('');
    const [checkingTwoFA,  setCheckingTwoFA]  = useState(false);
    const router = useRouter();

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', h);
        return () => document.removeEventListener('keydown', h);
    }, [onClose]);

    useEffect(() => {
        if (step !== 2) return;
        setCheckingTwoFA(true);
        api.get('/auth/2fa/status').then(r => setTwoFAEnabled(r.data.enabled)).catch(() => {}).finally(() => setCheckingTwoFA(false));
    }, [step]);

    const handleDelete = async () => {
        if (!password) { setError('Введіть пароль'); return; }
        if (twoFAEnabled && twoFACode.length !== 6) { setError('Введіть 6-значний код 2FA'); return; }
        setLoading(true); setError('');
        try {
            await api.delete('/auth/account', { data: { password, ...(twoFAEnabled && twoFACode ? { twoFactorCode: twoFACode } : {}) } });
            useAuthStore.getState().logout();
            localStorage.removeItem('auth-storage');
            router.push('/auth/register');
        } catch (e: unknown) {
            const msg = getApiErrorMessage(e);
            setError(Array.isArray(msg) ? msg[0] : (msg ?? 'Помилка. Перевірте пароль.'));
        } finally { setLoading(false); }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center
            bg-black/50 backdrop-blur-sm p-4
            animate-in fade-in duration-200">
            <div className="bg-white dark:bg-white/[0.04] rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden
                border border-black/[0.06] dark:border-white/[0.06]
                animate-in zoom-in-95 fade-in duration-200">

                <div className="flex items-center justify-between px-5 py-4
                    border-b border-black/[0.05] dark:border-white/[0.05]">
                    <h3 className="font-semibold text-gray-900 dark:text-white/90 flex items-center gap-2">
                        <AlertTriangle size={16} className="text-red-500" /> Видалення акаунту
                    </h3>
                    <button onClick={onClose}
                        className="text-gray-400 dark:text-white/30 hover:text-gray-600 dark:hover:text-white/60 transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {step === 1 ? (
                    <div className="p-5">
                        <p className="text-[14px] text-gray-600 dark:text-white/60 mb-4 text-center">
                            Ви впевнені? Це незворотна дія.
                        </p>
                        <ul className="text-[13px] text-gray-500 dark:text-white/40 space-y-2
                            bg-red-50 dark:bg-red-500/10 p-4 rounded-xl mb-5
                            border border-red-100 dark:border-red-500/20">
                            <li className="flex gap-2"><span className="text-red-400">✕</span> Всі повідомлення зникнуть</li>
                            <li className="flex gap-2"><span className="text-red-400">✕</span> Друзі втратять зв&apos;язок з вами</li>
                            <li className="flex gap-2"><span className="text-red-400">✕</span> Дані неможливо буде відновити</li>
                        </ul>
                        <div className="flex flex-col gap-2">
                            <button onClick={() => setStep(2)}
                                className="w-full py-2.5 rounded-xl bg-red-500 hover:bg-red-600
                                    text-white text-[14px] font-semibold transition-colors">
                                Продовжити видалення
                            </button>
                            <button onClick={onClose}
                                className="w-full py-2.5 rounded-xl text-gray-600 dark:text-white/60
                                    hover:bg-gray-100 dark:hover:bg-white/[0.07]
                                    text-[14px] transition-colors">
                                Скасувати
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="p-5 space-y-3">
                        <div className="relative">
                            <input
                                type={showPass ? 'text' : 'password'}
                                value={password}
                                onChange={e => { setPassword(e.target.value); setError(''); }}
                                onKeyDown={e => { if (e.key === 'Enter' && !twoFAEnabled) handleDelete(); }}
                                placeholder="Ваш пароль" autoFocus
                                className="w-full px-4 py-2.5 pr-10 rounded-xl text-[14px] outline-none
                                    bg-gray-50 dark:bg-white/[0.06]
                                    text-gray-900 dark:text-white/90
                                    border border-transparent focus:border-red-400
                                    transition-all dark:placeholder:text-white/20"
                            />
                            <button onClick={() => setShowPass(v => !v)}
                                className="absolute right-3 top-1/2 -translate-y-1/2
                                    text-gray-300 dark:text-white/25 hover:text-gray-500 dark:hover:text-white/50">
                                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>

                        {checkingTwoFA && (
                            <div className="text-[12px] text-gray-400 dark:text-white/30 flex items-center gap-2">
                                <Loader2 size={12} className="animate-spin" /> Перевірка безпеки...
                            </div>
                        )}
                        {!checkingTwoFA && twoFAEnabled && (
                            <input
                                type="text" inputMode="numeric" maxLength={6}
                                value={twoFACode}
                                onChange={e => { setTwoFACode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                                onKeyDown={e => { if (e.key === 'Enter') handleDelete(); }}
                                placeholder="Код 2FA (000000)"
                                className="w-full px-4 py-2.5 rounded-xl text-center text-[14px] font-mono
                                    tracking-widest outline-none
                                    bg-gray-50 dark:bg-white/[0.06]
                                    text-gray-900 dark:text-white/90
                                    border border-transparent focus:border-red-400
                                    transition-all"
                            />
                        )}

                        {error && <p className="text-[13px] text-red-500">{error}</p>}

                        <div className="flex gap-2 pt-1">
                            <button onClick={() => setStep(1)}
                                className="flex-1 py-2.5 rounded-xl text-gray-600 dark:text-white/60
                                    bg-gray-100 dark:bg-white/[0.07]
                                    hover:bg-gray-200 dark:hover:bg-white/[0.1]
                                    text-[14px] transition-colors">
                                Назад
                            </button>
                            <button onClick={handleDelete} disabled={loading || !password}
                                className="flex-1 py-2.5 rounded-xl bg-red-500 hover:bg-red-600
                                    disabled:opacity-50 text-white text-[14px] font-semibold
                                    flex justify-center items-center gap-2 transition-colors">
                                {loading ? <Loader2 size={16} className="animate-spin" /> : 'Видалити'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
