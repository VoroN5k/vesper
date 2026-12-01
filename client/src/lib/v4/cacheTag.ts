// Tags that bind a cached payload to the exact message it was decrypted from. The server
// chooses message ids, so an id alone must never select cached plaintext: a hostile server
// could otherwise show one chat's message in another chat or under another sender.
import { bytesToHex, utf8 } from './encoding';

async function sha256Hex(parts: unknown[]): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', utf8(JSON.stringify(parts)) as Uint8Array<ArrayBuffer>);
    return bytesToHex(new Uint8Array(digest));
}

/** Full binding: chat, sender user and device, clientMsgId, edit counter and the stored content. */
export function messageTag(m: {
    conversationId: number; senderId: number; senderDeviceId: number | null; clientMsgId: string | null; editSeq: number; content: string;
}): Promise<string> {
    return sha256Hex(['vesper-cache-msg1', m.conversationId, m.senderId, m.senderDeviceId, m.clientMsgId, m.editSeq, m.content]);
}

/** Preview binding (sidebar, pins, reply quotes only know these fields). */
export function previewTag(conversationId: number, senderId: number, content: string): Promise<string> {
    return sha256Hex(['vesper-cache-preview1', conversationId, senderId, content]);
}
