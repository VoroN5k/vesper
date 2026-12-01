'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { useAttachmentUrl } from '@/src/hooks/useAttachmentUrl';
import type { FilePayload } from '@/src/lib/v4/payload';

interface Props {
    /** The message's fileUrl: authorizes the download and must match `file.path`. */
    fileUrl:   string;
    /** Decrypted payload: MIME, duration and waveform come from here (plan 5b). */
    file:      FilePayload;
    isMe:      boolean;
    localSrc?: string | null;
}

/**
 * Loads audio from an object URL. Chrome reports Infinity as the duration of recorded
 * WebM until it has seeked to the end once, so seek there and back.
 */
function loadAudio(url: string): Promise<HTMLAudioElement | null> {
    return new Promise((resolve) => {
        const audio = new Audio();
        let settled = false;
        const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(tid);
            audio.oncanplay = audio.onerror = audio.ontimeupdate = null;
            resolve(ok ? audio : null);
        };
        audio.oncanplay = () => {
            if (Number.isFinite(audio.duration) && audio.duration > 0) { finish(true); return; }
            audio.ontimeupdate = () => { audio.ontimeupdate = null; audio.currentTime = 0; finish(true); };
            audio.currentTime = 1e101;
        };
        audio.onerror = () => finish(false);
        const tid = setTimeout(() => finish(audio.readyState >= 3), 6000);
        audio.preload = 'auto';
        audio.src = url;
        audio.load();
    });
}

export function VoiceBubble({ fileUrl, file, isMe, localSrc }: Readonly<Props>) {
    const t = useTranslations('message');
    // Downloaded on the first play: the duration and waveform already come from the payload.
    const [want, setWant] = useState(false);
    const att = useAttachmentUrl(fileUrl, file, localSrc, want);
    const storedDuration = file.meta?.duration ?? 0;
    const waveform = file.meta?.waveform ?? [];

    const [audioState, setAudioState] = useState<{ url: string; audio: HTMLAudioElement | null } | null>(null);
    const [playing, setPlaying] = useState(false);
    const [progress, setProgress] = useState(0);
    const [audioDuration, setAudioDuration] = useState<number | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    const readyUrl = want && att.status === 'ready' ? att.url : null;

    useEffect(() => {
        if (!readyUrl) return;
        let alive = true;
        loadAudio(readyUrl).then((audio) => {
            if (!alive) { audio?.pause(); return; }
            audioRef.current = audio;
            if (audio) {
                if (Number.isFinite(audio.duration) && audio.duration > 0) setAudioDuration(audio.duration);
                audio.ontimeupdate = () => {
                    const known = Number.isFinite(audio.duration) && audio.duration > 0;
                    if (known) setAudioDuration(audio.duration);
                    setProgress(audio.currentTime / (known ? audio.duration : storedDuration || 1));
                };
                audio.onended = () => { setPlaying(false); setProgress(0); };
            }
            setAudioState({ url: readyUrl, audio });
            // The click that requested the download also means "play".
            audio?.play().then(() => setPlaying(true), () => setPlaying(false));
        });
        return () => {
            alive = false;
            const a = audioRef.current;
            if (a) { a.ontimeupdate = null; a.onended = null; a.pause(); }
            audioRef.current = null;
        };
    }, [readyUrl, storedDuration]);

    const loaded = audioState?.url === readyUrl ? audioState : null;
    const status: 'idle' | 'loading' | 'ready' | 'error' =
        att.status === 'error' || (loaded && !loaded.audio) ? 'error'
            : loaded?.audio ? 'ready' : want ? 'loading' : 'idle';

    const toggle = useCallback(async () => {
        if (!want) { setWant(true); return; }
        const a = audioRef.current;
        if (!a || status !== 'ready') return;
        if (playing) { a.pause(); setPlaying(false); return; }
        try { await a.play(); setPlaying(true); } catch { setPlaying(false); }
    }, [playing, status, want]);

    const handleBarClick = useCallback((idx: number, total: number) => {
        const a = audioRef.current;
        if (!a || status !== 'ready') return;
        const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : storedDuration;
        if (!dur) return;
        a.currentTime = (idx / total) * dur;
        setProgress(idx / total);
    }, [status, storedDuration]);

    const barCount = 40;
    const bars: number[] = [];
    for (let i = 0; i < barCount; i++) {
        bars.push(waveform.length === 0
            ? 0.15 + Math.sin(i * 0.5) * 0.1
            : Math.max(0.05, (waveform[Math.floor((i * waveform.length) / barCount)] ?? 13) / 255));
    }
    const playedBars = Math.floor(progress * barCount);
    const total = audioDuration ?? storedDuration;
    const shown = playing ? progress * (total || 1) : total;
    const fmt = (s: number) =>
        `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

    if (status === 'error') {
        return (
            <div className={`flex items-center gap-2 text-xs py-1 ${isMe ? 'text-indigo-200' : 'text-slate-400'}`}>
                <span>🎙 {t('voice_failed')}</span>
                {readyUrl && (
                    <a href={readyUrl} download={file.name} className={`underline cursor-pointer ${isMe ? 'text-indigo-200' : 'text-violet-500'}`}>
                        {t('download')}
                    </a>
                )}
            </div>
        );
    }

    return (
        <div className="flex items-center gap-2.5 min-w-[200px] max-w-[260px]">
            <button onClick={toggle} disabled={status === 'loading'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed
                        ${status !== 'loading' ? 'cursor-pointer' : 'cursor-default'}
                        ${isMe ? 'bg-white/20 hover:bg-white/30' : 'bg-violet-100 dark:bg-violet-900/30 hover:bg-violet-200 dark:hover:bg-violet-900/50'}`}>
                {status === 'loading'
                    ? <Loader2 size={14} className={`animate-spin ${isMe ? 'text-white' : 'text-violet-400'}`} />
                    : playing
                        ? <svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15" className={isMe ? 'text-white' : 'text-violet-600 dark:text-violet-400'}><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                        : <svg viewBox="0 0 24 24" fill="currentColor" width="15" height="15" className={`ml-0.5 ${isMe ? 'text-white' : 'text-violet-600 dark:text-violet-400'}`}><polygon points="5,3 19,12 5,21"/></svg>}
            </button>
            <div className="flex-1 flex flex-col gap-1">
                <div className="flex items-center gap-[2px] h-6">
                    {bars.map((v, i) => (
                        <button key={i} onClick={() => handleBarClick(i, barCount)}
                                disabled={status !== 'ready'}
                                className={`flex-1 rounded-full transition-colors
                                    ${status === 'ready' ? 'cursor-pointer' : 'cursor-default'}
                                    ${i < playedBars
                                    ? (isMe ? 'bg-white' : 'bg-violet-500')
                                    : (isMe ? 'bg-white/40' : 'bg-slate-300 dark:bg-slate-600')}`}
                                style={{ height: `${Math.max(3, v * 24)}px` }} />
                    ))}
                </div>
                <span className={`text-[10px] font-mono ${isMe ? 'text-indigo-200' : 'text-slate-400'}`}>
                    {fmt(shown)}
                </span>
            </div>
        </div>
    );
}
