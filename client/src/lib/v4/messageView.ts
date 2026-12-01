// What a message shows. Public channels show their "p1:" text. Direct chats and groups show
// the decrypted v4 payload (lib/v4/messenger.ts); their content string is ciphertext and is
// never rendered — a failed or missing decryption shows a "cannot decrypt" marker instead.
import type { ConversationType, Message } from '@/src/types/conversation.types';
import { attachmentMatches } from '../attachments';
import { decodeChannelContent, decodeChannelPayload } from './channelContent';
import type { ServerMessage, Shown } from './messenger';
import type { CallPayload, V4Payload } from './payload';

const PREVIEW_MAX = 120;

/** The text of a text payload; null for attachments. */
export function payloadText(p: V4Payload): string | null {
    return p.t === 'text' ? p.body : null;
}

/** A short English label of a call record (previews; the chat row has its own translated one). */
function callLabel(p: CallPayload): string {
    const what = p.kind === 'video' ? 'video call' : 'call';
    switch (p.outcome) {
        case 'answered': return `📞 ${what[0].toUpperCase()}${what.slice(1)}`;
        case 'missed':   return `📞 Missed ${what}`;
        case 'declined': return `📞 Declined ${what}`;
        case 'busy':     return `📞 Busy`;
    }
}

/** Sidebar / reply / search preview of a decrypted message, or null when unreadable. */
export function previewText(shown: Shown): string | null {
    if (!shown.ok) return null;
    const p = shown.payload;
    switch (p.t) {
        case 'text': return p.body.slice(0, PREVIEW_MAX);
        case 'file':
            if (p.mime.startsWith('audio/') && p.meta?.duration !== undefined) return '🎤 Voice message';
            return `📎 ${p.name}`.slice(0, PREVIEW_MAX);
        case 'sticker': return '🩷 Sticker';
        case 'gif': return '🎞 GIF';
        case 'call': return callLabel(p);
    }
}

/** Sidebar preview of a message as shown (text, or an attachment label); '' when unreadable. */
export function messagePreview(m: Message): string {
    if (m.content) return m.content;
    return m._payload ? previewText({ ok: true, payload: m._payload }) ?? '' : '';
}

/** A channel post: "p1:" text or a "p2:" public payload. */
function channelShown(content: string): Shown {
    const text = decodeChannelContent(content);
    if (text !== null) return { ok: true, payload: { v: 1, t: 'text', body: text } };
    const decoded = decodeChannelPayload(content);
    if (decoded?.ok) return { ok: true, payload: decoded.payload };
    return { ok: false, reason: 'bad_payload' };
}

function channelPreview(content: string): string {
    const text = decodeChannelContent(content);
    if (text !== null) return text;
    const shown = channelShown(content);
    return previewText(shown) ?? '';
}

export function toDisplayMessage(
    msg: Message, type: ConversationType | undefined, shown?: Shown, state?: 'ok' | 'waiting' | 'failed',
): Message {
    let replyTo: Message['replyTo'];
    if (type === 'CHANNEL') {
        shown = channelShown(msg.content ?? '');
        replyTo = msg.replyTo ? { ...msg.replyTo, content: channelPreview(msg.replyTo.content ?? '') } : msg.replyTo;
    } else {
        // The reply preview comes from the server as ciphertext; the caller fills it from the cache.
        replyTo = msg.replyTo ? { ...msg.replyTo, content: '' } : msg.replyTo;
    }
    // A file payload must point at this message's fileUrl and only a file payload may have one:
    // otherwise the server moved an attachment between messages (plan 5b §4.1).
    if (!shown?.ok || !attachmentMatches(msg.fileUrl, shown.payload)) {
        return {
            ...msg, content: '', replyTo, _undecryptable: true, _payload: undefined,
            _decryptState: state === 'waiting' ? 'waiting' : 'failed',
        };
    }
    const text = payloadText(shown.payload);
    return { ...msg, content: text ?? '', replyTo, _undecryptable: undefined, _decryptState: undefined, _payload: shown.payload };
}

/** Sidebar / search preview text of a channel post, or null when it needs decryption. */
export function toPreviewText(content: string, type: ConversationType | undefined): string | null {
    return type === 'CHANNEL' ? decodeChannelContent(content) : null;
}

/** The fields Messenger needs from a message as the server sent it. */
export function asServerMessage(m: Message): ServerMessage {
    return {
        id: Number(m.id), conversationId: m.conversationId, senderId: Number(m.senderId),
        senderDeviceId: m.senderDeviceId ?? null, clientMsgId: m.clientMsgId ?? null, editSeq: m.editSeq ?? 0,
        content: m.content ?? '', envelopes: m.envelopes, groupKeyMessage: m.groupKeyMessage ?? null,
        historyEnvelope: m.historyEnvelope ?? null,
    };
}

