// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import type { Messenger } from '@/src/lib/v4/messenger';
import type { Conversation } from '@/src/types/conversation.types';
import type { CallPayload } from '@/src/lib/v4/payload';
import { useCallRecordSender } from './useCallRecordSender';

const record: CallPayload = { v: 1, t: 'call', kind: 'audio', outcome: 'answered', dur: 12 };
const conv = { id: 5, type: 'DIRECT' } as Conversation;

function setup(conversations: Conversation[], connected = true) {
    const emit = vi.fn();
    const socket = { connected, emit } as unknown as Socket;
    const prepareSend = vi.fn(async () => ({ conversationId: 5, clientMsgId: 'm1', content: 'v4:x' }));
    const messenger = { prepareSend } as unknown as Messenger;
    const { result } = renderHook(() => useCallRecordSender(socket, messenger, conversations));
    return { send: result.current, emit, prepareSend };
}

describe('useCallRecordSender', () => {
    it('seals the record for the chat like any message and sends it', async () => {
        const { send, emit, prepareSend } = setup([conv]);
        await send(5, record);
        expect(prepareSend).toHaveBeenCalledWith({ id: 5, type: 'DIRECT' }, record);
        expect(emit).toHaveBeenCalledWith('sendMessage', { conversationId: 5, clientMsgId: 'm1', content: 'v4:x' });
    });

    it('sends nothing for an unknown chat or a channel, or while offline', async () => {
        const a = setup([]);
        await a.send(5, record);
        const b = setup([{ id: 5, type: 'CHANNEL' } as Conversation]);
        await b.send(5, record);
        const c = setup([conv], false);
        await c.send(5, record);
        for (const x of [a, b, c]) expect(x.emit).not.toHaveBeenCalled();
    });

    it('a failure to seal is swallowed (the call itself already ended)', async () => {
        const { send, emit, prepareSend } = setup([conv]);
        prepareSend.mockRejectedValueOnce(new Error('no devices'));
        await expect(send(5, record)).resolves.toBeUndefined();
        expect(emit).not.toHaveBeenCalled();
    });
});
