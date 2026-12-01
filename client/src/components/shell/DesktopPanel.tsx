'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, MessageCircle, Settings, Users } from 'lucide-react';
import type { Tab } from '@/src/lib/ui/navState';
import { clampSidebarWidth, loadSidebarWidth, saveSidebarWidth, SIDEBAR_MAX, SIDEBAR_MIN } from '@/src/lib/ui/sidebarWidth';

const KEY_STEP = 16;

/**
 * Leading element for a screen header: on desktop the ☰ menu button, on mobile null.
 * Screens render it at the start of their header row.
 */
const HeaderSlotContext = createContext<ReactNode>(null);
export const useHeaderSlot = () => useContext(HeaderSlotContext);

interface PanelMenuProps {
    tab: Tab;
    pendingRequestsCount: number;
    onSelectTab: (tab: Tab) => void;
}

function PanelMenu({ tab, pendingRequestsCount, onSelectTab }: PanelMenuProps) {
    const t = useTranslations('shell');
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', esc);
        return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc); };
    }, [open]);

    const items: { id: Tab; icon: typeof Users }[] = [
        { id: 'chats', icon: MessageCircle },
        { id: 'contacts', icon: Users },
        { id: 'settings', icon: Settings },
    ];

    return (
        <div ref={ref} className="relative shrink-0">
            <button type="button" onClick={() => setOpen(o => !o)} aria-label={t('menu')} aria-expanded={open}
                    className="relative w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors hover:bg-white/10"
                    style={{ color: 'var(--text-2)', background: 'rgba(255,255,255,0.06)' }}>
                <Menu size={17} />
                {pendingRequestsCount > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full star-fill" />}
            </button>
            <AnimatePresence>
                {open && (
                    <motion.div role="menu"
                                initial={{ opacity: 0, scale: 0.92, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95 }} transition={{ duration: 0.15 }}
                                style={{ transformOrigin: 'top left', background: 'var(--bg-elevated)' }}
                                className="glass absolute top-11 left-0 z-40 w-52 rounded-2xl py-1.5 shadow-2xl">
                        {items.map(({ id, icon: Icon }) => (
                            <button key={id} type="button" role="menuitem"
                                    onClick={() => { onSelectTab(id); setOpen(false); }}
                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] cursor-pointer hover:bg-white/5"
                                    style={{ color: tab === id ? 'var(--highlight)' : 'var(--text-1)' }}>
                                <Icon size={17} />
                                <span className="flex-1 text-left">{t(`tabs.${id}`)}</span>
                                {id === 'contacts' && pendingRequestsCount > 0 && (
                                    <span className="min-w-[18px] h-[18px] px-1 rounded-full star-fill text-white text-[10px] font-bold flex items-center justify-center">
                                        {pendingRequestsCount > 99 ? '99+' : pendingRequestsCount}
                                    </span>
                                )}
                            </button>
                        ))}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

interface DesktopPanelProps extends PanelMenuProps {
    children: ReactNode;
}

/** Floating, resizable left panel of the desktop shell. */
export function DesktopPanel({ tab, pendingRequestsCount, onSelectTab, children }: DesktopPanelProps) {
    const t = useTranslations('shell');
    const [width, setWidth] = useState(loadSidebarWidth);
    const drag = useRef<{ startX: number; startW: number } | null>(null);

    return (
        <aside className="relative shrink-0 z-20 flex flex-col rounded-2xl overflow-hidden"
               style={{ width, background: 'var(--panel-bg)', border: '1px solid var(--border)' }}>
            <HeaderSlotContext.Provider value={<PanelMenu tab={tab} pendingRequestsCount={pendingRequestsCount} onSelectTab={onSelectTab} />}>
                <div className="flex-1 min-h-0 flex flex-col">{children}</div>
            </HeaderSlotContext.Provider>

            <div role="separator" aria-orientation="vertical" aria-label={t('resize')} tabIndex={0}
                 aria-valuenow={width} aria-valuemin={SIDEBAR_MIN} aria-valuemax={SIDEBAR_MAX}
                 className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-white/10 focus-visible:bg-white/20 outline-none transition-colors"
                 onKeyDown={e => {
                     const step = e.key === 'ArrowRight' ? KEY_STEP : e.key === 'ArrowLeft' ? -KEY_STEP : 0;
                     if (!step) return;
                     e.preventDefault();
                     const next = clampSidebarWidth(width + step);
                     setWidth(next);
                     saveSidebarWidth(next);
                 }}
                 onPointerDown={e => {
                     drag.current = { startX: e.clientX, startW: width };
                     e.currentTarget.setPointerCapture(e.pointerId);
                 }}
                 onPointerMove={e => {
                     if (!drag.current) return;
                     setWidth(clampSidebarWidth(drag.current.startW + e.clientX - drag.current.startX));
                 }}
                 onPointerUp={() => {
                     if (!drag.current) return;
                     drag.current = null;
                     saveSidebarWidth(width);
                 }}
                 onPointerCancel={() => { drag.current = null; }} />
        </aside>
    );
}
