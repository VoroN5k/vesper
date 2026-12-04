'use client';

import { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { useTranslations } from 'next-intl';
import { ApproveDeviceDialog } from '@/src/components/settings/ApproveDeviceDialog';
import { Owl } from '@/src/components/ui/Owl';
import { AuthButton } from '@/src/components/auth/AuthButton';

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
        <div role="alertdialog" aria-labelledby="approval-prompt-title"
             className="auth-card font-onest fixed bottom-4 right-4 z-[90] w-[min(360px,calc(100vw-2rem))] rounded-[22px] p-4">
            <div className="flex items-start gap-3">
                <Owl mood="idle" size={40} className="shrink-0" />
                <div className="min-w-0">
                    <p id="approval-prompt-title" className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>{t('prompt_title')}</p>
                    <p className="text-[12.5px] mt-1 break-words" style={{ color: 'var(--text-2)' }}>
                        {request.userAgent ?? '?'}
                    </p>
                    <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                        {request.location ? `${request.location} · ` : ''}{new Date(request.createdAt).toLocaleString()}
                    </p>
                    <p className="text-[12px] mt-2 leading-snug" style={{ color: 'var(--text-3)' }}>{t('prompt_hint')}</p>
                </div>
            </div>
            <div className="flex gap-2 mt-3">
                <AuthButton type="button" variant="ghost" onClick={() => setRequest(null)}>{t('not_me')}</AuthButton>
                <AuthButton type="button" onClick={() => setApproving(true)}>{t('approve')}</AuthButton>
            </div>
        </div>
    );
}
