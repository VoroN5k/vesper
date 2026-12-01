import type { ReactNode } from 'react';

/** Centered card used by the account setup screens. */
export function AccountCard({ icon, title, children }: Readonly<{ icon: ReactNode; title: string; children: ReactNode }>) {
    return (
        <div className="flex-1 flex items-center justify-center p-4" style={{ minHeight: '100dvh', background: 'var(--bg-base)' }}>
            <div className="w-full max-w-md rounded-2xl p-6 modal-enter"
                 style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', boxShadow: '0 8px 40px rgba(0,0,0,0.4)' }}>
                <div className="flex items-center gap-3 mb-4">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center"
                         style={{ background: 'var(--accent-dim)', border: '1px solid var(--border-accent)' }}>
                        {icon}
                    </div>
                    <h1 className="text-[16px] font-semibold" style={{ color: 'var(--text-1)' }}>{title}</h1>
                </div>
                {children}
            </div>
        </div>
    );
}
