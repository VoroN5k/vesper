// v4 message binding: the identity of one message version that every v4 ciphertext is
// bound to (docs/ARCHITECTURE.md "M2 formats"). Same 44-byte layout as Rust
// MessageBinding::to_bytes:
//   conversationId(8 BE) ‖ senderUserId(8 BE) ‖ senderDeviceId(8 BE) ‖ clientMsgId(16) ‖ editSeq(4 BE)
import { be32, be64, bytesToHex, concat, hexToBytes } from './encoding';

export interface Binding {
    conversationId: number;
    senderUserId: number;
    senderDeviceId: number;
    /** 32 lowercase hex characters (16 random bytes). */
    clientMsgId: string;
    /** 0 for the original message, +1 per edit. */
    editSeq: number;
}

export const BINDING_LEN = 44;

export function clientMsgIdBytes(clientMsgId: string): Uint8Array {
    const b = hexToBytes(clientMsgId);
    if (!b || b.length !== 16) throw new RangeError('clientMsgId must be 32 lowercase hex characters');
    return b;
}

export function bindingBytes(b: Binding): Uint8Array {
    return concat(
        be64(b.conversationId),
        be64(b.senderUserId),
        be64(b.senderDeviceId),
        clientMsgIdBytes(b.clientMsgId),
        be32(b.editSeq),
    );
}

export function newClientMsgId(): string {
    return bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
}
