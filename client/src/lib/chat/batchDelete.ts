import type { Socket } from 'socket.io-client';

// Deletes several messages over the existing socket event, one at a time, and reports which went
// through. Each id resolves on `messageDeleted` (ok) or on `deleteFailed` for it (failed). A rate
// limit of deleteMessage or a timeout (the server is silent) fails it and all the rest, so a stuck
// run takes one timeout, not one per message. Offline nothing is sent: socket.io would buffer the
// emits and run the deletes later, after the user was told they failed.

export async function deleteMessages(socket: Socket, ids: number[], timeoutMs = 5000): Promise<{ ok: number[]; failed: number[] }> {
    const ok: number[] = [];
    const failed: number[] = [];
    if (!socket.connected) return { ok, failed: [...ids] };

    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const outcome = await new Promise<'ok' | 'failed' | 'stop'>(resolve => {
            const finish = (r: 'ok' | 'failed' | 'stop') => {
                clearTimeout(timer);
                socket.off('messageDeleted', onDeleted);
                socket.off('deleteFailed', onFailed);
                socket.off('rateLimited', onLimited);
                resolve(r);
            };
            const onDeleted = (d: { messageId?: number }) => { if (d?.messageId === id) finish('ok'); };
            const onFailed = (d: { messageId?: number }) => { if (d?.messageId === id) finish('failed'); };
            const onLimited = (d: { event?: string }) => { if (d?.event === 'deleteMessage') finish('stop'); };
            const timer = setTimeout(() => finish('stop'), timeoutMs);
            socket.on('messageDeleted', onDeleted);
            socket.on('deleteFailed', onFailed);
            socket.on('rateLimited', onLimited);
            socket.emit('deleteMessage', { messageId: id });
        });
        if (outcome === 'ok') ok.push(id);
        else if (outcome === 'failed') failed.push(id);
        else { failed.push(...ids.slice(i)); break; }
    }
    return { ok, failed };
}
