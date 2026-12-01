'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';

export interface MenuItem {
    id: string;
    label: string;
    icon: ReactNode;
    danger?: boolean;
    onSelect: () => void;
}

interface FloatingMenuProps {
    at: { clientX: number; clientY: number };
    items: MenuItem[];
    onClose: () => void;
    /** Shown above the items, e.g. the quick reactions of the message menu. */
    header?: ReactNode;
}

const MARGIN = 8;

/** Glass context menu opened at a press point and kept inside the viewport. */
export function FloatingMenu({ at, items, onClose, header }: FloatingMenuProps) {
    const ref = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ left: number; top: number; origin: string }>({ left: at.clientX, top: at.clientY, origin: 'top left' });

    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const { width, height } = el.getBoundingClientRect();
        const flipX = at.clientX + width + MARGIN > window.innerWidth;
        const flipY = at.clientY + height + MARGIN > window.innerHeight;
        const clamp = (v: number, size: number, max: number) => Math.max(MARGIN, Math.min(v, max - size - MARGIN));
        const left = clamp(flipX ? at.clientX - width : at.clientX, width, window.innerWidth);
        const top = clamp(flipY ? at.clientY - height : at.clientY, height, window.innerHeight);
        setPos({ left, top, origin: `${flipY ? 'bottom' : 'top'} ${flipX ? 'right' : 'left'}` });
    }, [at.clientX, at.clientY]);

    useEffect(() => {
        const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        // Height-only resizes come from the mobile address bar and keyboard: the menu stays.
        const width = window.innerWidth;
        const resize = () => { if (window.innerWidth !== width) onClose(); };
        // Next tick: the pointerup/click that opened the menu must not close it.
        const id = setTimeout(() => {
            window.addEventListener('pointerdown', close);
            window.addEventListener('keydown', esc);
            window.addEventListener('resize', resize);
        }, 0);
        return () => {
            clearTimeout(id);
            window.removeEventListener('pointerdown', close);
            window.removeEventListener('keydown', esc);
            window.removeEventListener('resize', resize);
        };
    }, [onClose]);

    useEffect(() => { ref.current?.querySelector<HTMLButtonElement>('button')?.focus(); }, []);

    return createPortal(
        <motion.div ref={ref} role="menu"
                    initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                    className="glass no-callout fixed z-[60] min-w-[200px] rounded-2xl py-1.5 shadow-2xl"
                    style={{ left: pos.left, top: pos.top, transformOrigin: pos.origin, background: 'var(--bg-elevated)' }}>
            {header}
            {items.map(item => (
                <button key={item.id} type="button" role="menuitem"
                        onClick={() => { item.onSelect(); onClose(); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] text-left cursor-pointer hover:bg-white/5 focus:bg-white/5 outline-none"
                        style={{ color: item.danger ? 'var(--red)' : 'var(--text-1)' }}>
                    <span style={{ color: item.danger ? 'var(--red)' : 'var(--text-2)' }}>{item.icon}</span>
                    {item.label}
                </button>
            ))}
        </motion.div>,
        document.body,
    );
}
