'use client';

import { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { ShieldQuestion } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ApproveDeviceDialog } from '@/src/components/settings/ApproveDeviceDialog';

interface Request { id: string; userAgent: string | null; location: string | null; createdAt: string }

type Approve = (req: { id: string; code: string }) => Promise<'approved' | 'bad_code' | 'not_found' | 'conflict'>;

function parseRequest(d: unknown): Request | null {
    const r = d as Partial<Record<keyof Request, unknown>> | null;
    if (!r || typeof r.id !== 'string' || !/^[0-9a-f]{32}$/.test(r.id)) return null;
    return {
        id: r.id,
        userAgent: typeof r.userAgent === 'string' ? r.userAgent.slice(0, 200) : null,
        location: typeof r.location === 'string' ? r.location.slice(0, 100) : null,
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
    };
}

/** "New login" prompt on a ready device when another device of this account asks for the keys. */
export function ApprovalPrompt({ socket, onApprove }: Readonly<{ socket: Socket | null; onApprove: Approve }>) {
    const t = useTranslations('devices');
    const [request, setRequest] = useState<Request | null>(null);
    const [approving, setApproving] = useState(false);
    const approvingRef = useRef(false);
    useEffect(() => { approvingRef.current = approving; }, [approving]);

    useEffect(() => {
        if (!socket) return;
        const onRequested = (d: unknown) => {
            const r = parseRequest(d);
            if (r) { setRequest(r); setApproving(false); }
        };
        // Approved from another of the user's devices: this prompt is done.
        const onCompleted = (d: unknown) => {
            const id = (d as { id?: unknown } | null)?.id;
            // On the device that approved, the dialog stays open to show its result.
            if (!approvingRef.current) setRequest((r) => (r && r.id === id ? null : r));
        };
        socket.on('deviceApprovalRequested', onRequested);
        socket.on('deviceApprovalCompleted', onCompleted);
        return () => {
            socket.off('deviceApprovalRequested', onRequested);
            socket.off('deviceApprovalCompleted', onCompleted);
        };
    }, [socket]);

    if (!request) return null;
    if (approving) {
        return <ApproveDeviceDialog presetId={request.id} onApprove={onApprove} onClose={() => setRequest(null)} />;
    }
    return (
        <div className="fixed bottom-4 right-4 z-[90] w-[min(360px,calc(100vw-2rem))] rounded-2xl p-4 shadow-2xl"
             style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-accent)' }}>
            <div className="flex items-start gap-3">
                <ShieldQuestion size={18} className="shrink-0 mt-0.5" style={{ color: 'var(--accent-bright)' }} />
                <div className="min-w-0">
                    <p className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>{t('prompt_title')}</p>
                    <p className="text-[12px] mt-1 break-words" style={{ color: 'var(--text-2)' }}>
                        {request.userAgent ?? '?'}
                    </p>
                    <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                        {request.location ? `${request.location} · ` : ''}{new Date(request.createdAt).toLocaleString()}
                    </p>
                    <p className="text-[11px] mt-2" style={{ color: 'var(--text-3)' }}>{t('prompt_hint')}</p>
                </div>
            </div>
            <div className="flex gap-2 mt-3">
                <button onClick={() => setApproving(true)}
                        className="flex-1 py-2 rounded-xl text-[13px] font-semibold text-white cursor-pointer" style={{ background: 'var(--accent)' }}>
                    {t('approve')}
                </button>
                <button onClick={() => setRequest(null)}
                        className="flex-1 py-2 rounded-xl text-[13px] cursor-pointer" style={{ color: 'var(--text-2)', border: '1px solid var(--border)' }}>
                    {t('not_me')}
                </button>
            </div>
        </div>
    );
}
