import type { Conversation } from '@/src/types/conversation.types';

export type ConvPreview =
    | { kind: 'text'; text: string }
    | { kind: 'sticker' | 'gif' | 'waiting' | 'encrypted' | 'file' | 'none' };

/** What the chat list shows as the last-message line. */
export function convPreview(conv: Pick<Conversation, 'type' | 'lastMessage'>): ConvPreview {
    const m = conv.lastMessage;
    if (!m) return { kind: 'none' };
    if (m._decryptState === 'waiting') return { kind: 'waiting' };
    if (m.content?.startsWith('[sticker]')) return { kind: 'sticker' };
    if (m.content?.startsWith('[gif]')) return { kind: 'gif' };
    if (m.content) return { kind: 'text', text: m.content };
    if (conv.type !== 'CHANNEL') return { kind: 'encrypted' };
    return m.fileUrl ? { kind: 'file' } : { kind: 'none' };
}

const DAY = 86_400_000;

/** Today → time; within the last 6 days → short weekday; older → dd.mm. */
export function formatListTime(iso: string, now: Date, locale: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const tag = locale === 'uk' ? 'uk-UA' : 'en-GB';
    if (d.toDateString() === now.toDateString()) {
        return d.toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' });
    }
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (d.getTime() >= startOfToday - 6 * DAY) {
        return d.toLocaleDateString(tag, { weekday: 'short' });
    }
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}
