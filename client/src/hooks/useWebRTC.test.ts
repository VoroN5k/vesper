// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { useWebRTC, type IncomingCallData } from './useWebRTC';

/** A socket that records emits and lets the test deliver server events. */
function fakeSocket() {
    const handlers = new Map<string, Set<(p: unknown) => void>>();
    const emitted: { event: string; payload: unknown }[] = [];
    const socket = {
        on: (e: string, h: (p: unknown) => void) => { (handlers.get(e) ?? handlers.set(e, new Set()).get(e)!).add(h); return socket; },
        off: (e: string, h: (p: unknown) => void) => { handlers.get(e)?.delete(h); return socket; },
        emit: (event: string, payload: unknown) => { emitted.push({ event, payload }); return socket; },
        timeout: () => ({ emitWithAck: async () => ({ callId: 'out-1' }) }),
    };
    const deliver = async (e: string, p: unknown) => { await act(async () => { handlers.get(e)?.forEach(h => h(p)); }); };
    return { socket: socket as unknown as Socket, emitted, deliver };
}

const incoming: IncomingCallData = {
    callId: 'call-1', conversationId: 5, callerId: 2, callerName: 'alice', callerAvatar: null, callType: 'audio',
};

afterEach(() => { vi.unstubAllGlobals(); });

describe('useWebRTC with several devices', () => {
    // Bug 2026-12-01: bob accepted on his phone, his PC kept ringing.
    it('stops ringing quietly when the call is answered on another device', async () => {
        const { socket, emitted, deliver } = fakeSocket();
        const { result } = renderHook(() => useWebRTC(socket, 1));
        await deliver('incomingCall', incoming);
        expect(result.current.callState.status).toBe('incoming');

        await deliver('callAnsweredElsewhere', { callId: 'call-1' });

        expect(result.current.callState.status).toBe('idle');
        expect(emitted.map(e => e.event)).toEqual([]);
    });

    it('ignores "answered elsewhere" for another call', async () => {
        const { socket, deliver } = fakeSocket();
        const { result } = renderHook(() => useWebRTC(socket, 1));
        await deliver('incomingCall', incoming);
        await deliver('callAnsweredElsewhere', { callId: 'other' });
        expect(result.current.callState.status).toBe('incoming');
    });

    // A device that is only ringing must not set up a connection from an offer meant for the one
    // that accepted.
    it('a ringing device does not answer an SDP offer', async () => {
        const pcCtor = vi.fn();
        vi.stubGlobal('RTCPeerConnection', pcCtor);
        const { socket, emitted, deliver } = fakeSocket();
        renderHook(() => useWebRTC(socket, 1));
        await deliver('incomingCall', incoming);
        await deliver('sdpOffer', { callId: 'call-1', offer: { type: 'offer', sdp: 'v=0' } });
        expect(pcCtor).not.toHaveBeenCalled();
        expect(emitted.map(e => e.event)).not.toContain('sdpAnswer');
    });

    it('an end for another call does not end the ringing one', async () => {
        const { socket, deliver } = fakeSocket();
        const { result } = renderHook(() => useWebRTC(socket, 1));
        await deliver('incomingCall', incoming);
        await deliver('callEnded', { callId: 'other' });
        expect(result.current.callState.status).toBe('incoming');
        await deliver('callEnded', { callId: 'call-1' });
        expect(result.current.callState.status).toBe('ended');
    });
});

describe('useWebRTC call records (caller side)', () => {
    const stream = { getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [] };
    const calling = async () => {
        vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: vi.fn(async () => stream) } });
        const { socket, deliver } = fakeSocket();
        const onCallLog = vi.fn();
        const { result } = renderHook(() => useWebRTC(socket, 1, onCallLog));
        await act(async () => { await result.current.startCall(5, 2, 'audio'); });
        expect(result.current.callState.status).toBe('calling');
        return { result, deliver, onCallLog };
    };

    it('writes a declined call when the other side declines', async () => {
        const { deliver, onCallLog } = await calling();
        await deliver('callRejected', { callId: 'out-1' });
        expect(onCallLog).toHaveBeenCalledWith(5, { v: 1, t: 'call', kind: 'audio', outcome: 'declined' });
    });

    it('writes a missed call when the caller hangs up before an answer, once', async () => {
        const { result, deliver, onCallLog } = await calling();
        act(() => { result.current.endCall(); });
        await deliver('callEnded', { callId: 'out-1' });
        expect(onCallLog).toHaveBeenCalledTimes(1);
        expect(onCallLog).toHaveBeenCalledWith(5, { v: 1, t: 'call', kind: 'audio', outcome: 'missed' });
    });

    it('the callee writes nothing', async () => {
        const { socket, deliver } = fakeSocket();
        const onCallLog = vi.fn();
        renderHook(() => useWebRTC(socket, 1, onCallLog));
        await deliver('incomingCall', incoming);
        await deliver('callEnded', { callId: 'call-1' });
        expect(onCallLog).not.toHaveBeenCalled();
    });
});

