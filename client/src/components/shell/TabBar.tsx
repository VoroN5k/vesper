'use client';

import { useTranslations } from 'next-intl';
import { motion, useMotionValue, useTransform, type MotionValue } from 'framer-motion';
import { MessageCircle, Settings, Users } from 'lucide-react';
import type { Tab } from '@/src/lib/ui/navState';
import { screenWidth } from '@/src/hooks/useHorizontalSwipe';

interface TabBarProps {
    tab: Tab;
    pendingRequestsCount: number;
    unreadTotal: number;
    onSelect: (tab: Tab) => void;
    /** The tab swipe's finger offset: the active pill moves with it (one tab per screen width). */
    dragX?: MotionValue<number>;
}

function badgeText(n: number): string | null {
    if (n <= 0) return null;
    return n > 99 ? '99+' : String(n);
}

/** Floating glass tab bar of the mobile shell: Contacts · Chats · Settings. */
export function TabBar({ tab, pendingRequestsCount, unreadTotal, onSelect, dragX }: TabBarProps) {
    const t = useTranslations('shell.tabs');
    const still = useMotionValue(0);
    const pillX = useTransform(dragX ?? still, v => `${(-v / screenWidth()) * 100}%`);
    const items: { id: Tab; icon: typeof Users; badge: string | null }[] = [
        { id: 'contacts', icon: Users,         badge: badgeText(pendingRequestsCount) },
        { id: 'chats',    icon: MessageCircle, badge: badgeText(unreadTotal) },
        { id: 'settings', icon: Settings,      badge: null },
    ];

    return (
        <nav aria-label={t('label')}
             className="glass absolute z-30 left-[30px] right-[30px] h-[58px] rounded-full flex items-center justify-around px-1.5"
             style={{ bottom: 'max(10px, env(safe-area-inset-bottom))' }}>
            {items.map(({ id, icon: Icon, badge }) => {
                const active = tab === id;
                return (
                    <button key={id} type="button" onClick={() => onSelect(id)}
                            aria-current={active ? 'page' : undefined}
                            className="relative flex-1 h-[46px] rounded-full flex flex-col items-center justify-center gap-0.5 text-[11px] cursor-pointer"
                            style={{ color: active ? 'var(--highlight)' : 'var(--text-2)' }}>
                        {active && (
                            <motion.span layoutId="tabbar-active" className="absolute inset-0 rounded-full"
                                         style={{ background: 'rgba(255,255,255,0.10)', x: pillX }}
                                         transition={{ type: 'spring', stiffness: 500, damping: 40 }} />
                        )}
                        <Icon size={20} className="relative" aria-hidden="true" />
                        <span className="relative">{t(id)}</span>
                        {badge && (
                            <span className="absolute top-0.5 left-1/2 ml-2 min-w-[18px] h-[18px] px-1 rounded-full star-fill text-white text-[10px] font-bold flex items-center justify-center">
                                {badge}
                            </span>
                        )}
                    </button>
                );
            })}
        </nav>
    );
}
