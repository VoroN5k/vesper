'use client';

import { useTranslations } from 'next-intl';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react';
import type { CallPayload } from '@/src/lib/v4/payload';

/** 73 → "1:13", 3662 → "1:01:02". */
export function formatCallDuration(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Label key for a call record: the record is written by the caller, so `isMe` means "I called". */
function labelKey(call: CallPayload, isMe: boolean): string {
    switch (call.outcome) {
        case 'answered': return isMe ? 'outgoing' : 'incoming';
        case 'missed':   return isMe ? 'cancelled' : 'missed';
        case 'declined': return 'declined';
        case 'busy':     return 'busy';
    }
}

/** A call record in the chat (Telegram-like): direction and outcome, and the length of an answered call. */
export function CallBubble({ call, isMe }: Readonly<{ call: CallPayload; isMe: boolean }>) {
    const t = useTranslations('message.call');
    const missed = call.outcome !== 'answered';
    const Icon = missed && !isMe ? PhoneMissed : isMe ? PhoneOutgoing : PhoneIncoming;
    const KindIcon = call.kind === 'video' ? Video : Phone;
    return (
        <span className="flex items-center gap-2.5 pr-1 py-0.5">
            <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: isMe ? 'rgba(255,255,255,0.18)' : 'var(--accent-dim)' }}>
                <KindIcon size={17} style={{ color: isMe ? '#fff' : 'var(--accent-bright)' }} />
            </span>
            <span className="flex flex-col min-w-0">
                <span className="text-[15px] font-medium leading-tight" style={{ color: isMe ? '#fff' : 'var(--text-1)' }}>
                    {t(labelKey(call, isMe), { kind: call.kind })}
                </span>
                <span className="flex items-center gap-1 text-[12px] leading-tight mt-0.5"
                      style={{ color: missed && !isMe ? 'var(--red)' : isMe ? 'rgba(255,255,255,0.75)' : 'var(--text-3)' }}>
                    <Icon size={12} />
                    {call.dur !== undefined && <span className="tabular-nums">{formatCallDuration(call.dur)}</span>}
                </span>
            </span>
        </span>
    );
}
