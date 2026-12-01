'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { parseApprovalQr } from '@/src/lib/v4/approval';
import { decodeQrFrame } from '@/src/lib/v4/qrScan';
import type { PendingApprovalInfo } from '@/src/hooks/useAccount';

type Result = 'approved' | 'bad_code' | 'not_found' | 'conflict';

interface Props {
    /** Approve this request only (from the login prompt); otherwise the user picks one. */
    presetId?: string;
    onApprove: (req: { id: string; code: string }) => Promise<Result>;
    listPending?: () => Promise<PendingApprovalInfo[]>;
    onClose: () => void;
}

const SCAN_INTERVAL_MS = 250;

/** On an own `ready` device: approve a new device by scanning its QR or typing its code. */
export function ApproveDeviceDialog({ presetId, onApprove, listPending, onClose }: Readonly<Props>) {
    const t = useTranslations('devices');
    const [mode, setMode] = useState<'type' | 'scan'>('type');
    const [pending, setPending] = useState<PendingApprovalInfo[] | null>(null);
    const [selected, setSelected] = useState<string | null>(presetId ?? null);
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
    const videoRef = useRef<HTMLVideoElement>(null);

    useEffect(() => {
        if (presetId || !listPending) return;
        listPending().then((rows) => {
            setPending(rows);
            setSelected((s) => s ?? rows[0]?.id ?? null);
        }, () => setPending([]));
    }, [presetId, listPending]);

    const submit = useCallback(async (id: string, typed: string) => {
        if (presetId && id !== presetId) {
            setMessage({ ok: false, text: t('other_request') });
            return;
        }
        setBusy(true);
        setMessage(null);
        const res = await onApprove({ id, code: typed }).catch(() => 'not_found' as const);
        setBusy(false);
        const text = {
            approved: t('approved'), bad_code: t('bad_code'), not_found: t('not_found'), conflict: t('conflict'),
        }[res];
        setMessage({ ok: res === 'approved', text });
    }, [onApprove, presetId, t]);

    // Camera scan: read frames until a valid approval QR shows up.
    useEffect(() => {
        if (mode !== 'scan') return;
        let stream: MediaStream | null = null;
        let timer: ReturnType<typeof setInterval> | null = null;
        let stopped = false;
        const canvas = document.createElement('canvas');
        navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
            if (stopped) { s.getTracks().forEach((tr) => tr.stop()); return; }
            stream = s;
            const video = videoRef.current;
            if (!video) return;
            video.srcObject = s;
            void video.play();
            timer = setInterval(() => {
                if (!video.videoWidth) return;
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (!ctx) return;
                ctx.drawImage(video, 0, 0);
                const text = decodeQrFrame(ctx.getImageData(0, 0, canvas.width, canvas.height));
                const parsed = text ? parseApprovalQr(text) : null;
                if (!parsed) return;
                if (timer) clearInterval(timer);
                setMode('type');
                setSelected(parsed.id);
                setCode(parsed.code);
                void submit(parsed.id, parsed.code);
            }, SCAN_INTERVAL_MS);
        }, () => {
            setMode('type');
            setMessage({ ok: false, text: t('no_camera') });
        });
        return () => {
            stopped = true;
            if (timer) clearInterval(timer);
            stream?.getTracks().forEach((tr) => tr.stop());
        };
    }, [mode, submit, t]);

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="bg-white dark:bg-[#1c1c2a] rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden border border-black/[0.06] dark:border-white/[0.06]">
                <div className="flex items-center justify-between px-5 py-4 border-b border-black/[0.05] dark:border-white/[0.05]">
                    <h3 className="font-semibold text-gray-900 dark:text-white/90">{t('approve_title')}</h3>
                    <button onClick={onClose} aria-label={t('close')} className="text-gray-400 dark:text-white/30 cursor-pointer"><X size={18} /></button>
                </div>
                <div className="p-5 space-y-3">
                    {message?.ok ? (
                        <div className="flex items-center gap-2 text-[14px] text-emerald-600 dark:text-emerald-400">
                            <Check size={16} /> {message.text}
                        </div>
                    ) : mode === 'scan' ? (
                        <>
                            <video ref={videoRef} muted playsInline className="w-full rounded-xl bg-black aspect-square object-cover" />
                            <button onClick={() => setMode('type')} className="w-full text-[13px] text-violet-600 dark:text-violet-400 cursor-pointer">
                                {t('type_code_instead')}
                            </button>
                        </>
                    ) : (
                        <form onSubmit={(e) => { e.preventDefault(); if (selected) void submit(selected, code); }} className="space-y-3">
                            {!presetId && (
                                pending === null ? <Loader2 size={16} className="animate-spin" />
                                    : pending.length === 0 ? <p className="text-[13px] text-gray-500 dark:text-white/40">{t('no_pending')}</p>
                                        : (
                                            <select value={selected ?? ''} onChange={(e) => setSelected(e.target.value)}
                                                    className="w-full rounded-xl px-3 py-2 text-[13px] bg-gray-100 dark:bg-white/[0.06] text-gray-900 dark:text-white/90">
                                                {pending.map((p) => (
                                                    <option key={p.id} value={p.id}>
                                                        {(p.userAgent ?? '?').slice(0, 60)}{p.location ? ` · ${p.location}` : ''} · {new Date(p.createdAt).toLocaleTimeString()}
                                                    </option>
                                                ))}
                                            </select>
                                        )
                            )}
                            <label className="block text-[13px] text-gray-600 dark:text-white/60">{t('code_label')}</label>
                            <input value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} autoComplete="off"
                                   placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                                   className="w-full rounded-xl px-3 py-2.5 font-mono text-[13px] bg-gray-100 dark:bg-white/[0.06] text-gray-900 dark:text-white/90 outline-none" />
                            {message && <p className="text-[12px] text-red-500">{message.text}</p>}
                            <div className="flex gap-2">
                                <button type="button" onClick={() => { setMessage(null); setMode('scan'); }}
                                        className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-[13px] bg-gray-100 dark:bg-white/[0.07] text-gray-700 dark:text-white/70 cursor-pointer">
                                    <Camera size={14} /> {t('scan')}
                                </button>
                                <button type="submit" disabled={busy || !selected || !code.trim()}
                                        className="flex-1 py-2.5 rounded-xl bg-violet-600 text-white text-[13px] font-semibold disabled:opacity-40 cursor-pointer">
                                    {busy ? <Loader2 size={14} className="animate-spin inline" /> : t('approve')}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
