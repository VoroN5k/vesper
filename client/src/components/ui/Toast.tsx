'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

// One short glass toast at a time for results (forward done, N of M failed, cannot open a chat).
// The newest replaces the shown one; it hides by itself.

const HIDE_AFTER_MS = 2500;

const ToastContext = createContext<(text: string) => void>(() => {});

export function useToast(): (text: string) => void {
    return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toast, setToast] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const show = useCallback((text: string) => {
        setToast(text);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setToast(null), HIDE_AFTER_MS);
    }, []);

    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

    return (
        <ToastContext.Provider value={show}>
            {children}
            <div className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center"
                 style={{ bottom: 'calc(max(10px, env(safe-area-inset-bottom)) + 76px)' }}>
                <AnimatePresence>
                    {toast && (
                        <motion.div key="toast" role="status"
                                    className="glass rounded-full px-4 py-2 text-[13px] max-w-[90vw] text-center"
                                    style={{ color: 'var(--text-1)' }}
                                    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                                    transition={{ duration: 0.18 }}>
                            {toast}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </ToastContext.Provider>
    );
}
