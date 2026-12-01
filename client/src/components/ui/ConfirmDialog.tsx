'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';

interface ConfirmDialogProps {
    title: string;
    body?: string;
    confirmLabel: string;
    cancelLabel: string;
    danger?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

/** In-app confirmation (never window.confirm: it blocks the page and cannot be styled). */
export function ConfirmDialog({ title, body, confirmLabel, cancelLabel, danger, onConfirm, onCancel }: ConfirmDialogProps) {
    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
        window.addEventListener('keydown', esc);
        return () => window.removeEventListener('keydown', esc);
    }, [onCancel]);

    return createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-6" style={{ background: 'rgba(0,0,0,0.5)' }}
             onPointerDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
            <motion.div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title"
                        initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }}
                        transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                        className="glass w-full max-w-[320px] rounded-3xl p-5" style={{ background: 'var(--bg-elevated)' }}>
                <h2 id="confirm-title" className="text-[17px] font-semibold" style={{ color: 'var(--text-1)' }}>{title}</h2>
                {body && <p className="mt-1.5 text-[14px]" style={{ color: 'var(--text-2)' }}>{body}</p>}
                <div className="mt-5 flex justify-end gap-2">
                    <button type="button" onClick={onCancel} autoFocus
                            className="px-4 py-2 rounded-full text-[14px] cursor-pointer hover:bg-white/5" style={{ color: 'var(--text-2)' }}>
                        {cancelLabel}
                    </button>
                    <button type="button" onClick={onConfirm}
                            className="px-4 py-2 rounded-full text-[14px] font-semibold cursor-pointer"
                            style={{ color: '#fff', background: danger ? 'var(--red)' : 'var(--accent)' }}>
                        {confirmLabel}
                    </button>
                </div>
            </motion.div>
        </div>,
        document.body,
    );
}
