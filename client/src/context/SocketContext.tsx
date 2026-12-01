'use client';

import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { io, Socket } from "socket.io-client";
import { useAuthStore } from "@/src/store/useAuthStore";
import { refreshAccessToken } from "@/src/lib/axios";
import { freshTokenDelayMs, onServerDisconnect, refreshDelayMs, tokenExpSeconds, tokenTimes } from "@/src/lib/tokenTiming";

const SocketContext = createContext<Socket | null>(null);

export function SocketProvider({ children }: { children: ReactNode }) {
    const [socket, setSocket] = useState<Socket | null>(null);

    useEffect(() => {
        const newSocket = io(process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000', {
            autoConnect: false,
            transports: ['websocket'],
            path: '/rt',
            // Evaluated on every (re)connect, so the handshake always carries the
            // current access token from the store instead of a stale copy.
            auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
        });

        newSocket.on('connect',    () => console.log('Socket connected:', newSocket.id));
        // The server closes the socket when the token expires or the session ends (QA S3);
        // socket.io does not reconnect on its own after that.
        newSocket.on('disconnect', (reason) => {
            void onServerDisconnect(reason, refreshAccessToken, () => { newSocket.connect(); });
        });

        setSocket(newSocket);
        return () => { newSocket.disconnect(); };
    }, []);

    // Access tokens live 5 minutes: refresh one minute ahead, so an idle tab (no HTTP
    // traffic) keeps a valid token for its socket. The new token re-arms the timer.
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const schedule = (delayMs: number) => {
            clearTimeout(timer);
            timer = setTimeout(() => { void refreshAccessToken(); }, delayMs);
        };
        // A token restored at start-up may be old: time it by the local clock, once.
        const restored = useAuthStore.getState().accessToken;
        const restoredExp = restored ? tokenExpSeconds(restored) : null;
        if (restoredExp !== null) schedule(refreshDelayMs(restoredExp, Date.now()));
        // A token that just arrived: time it by its own lifetime (immune to clock skew).
        const unsub = useAuthStore.subscribe((s) => s.accessToken, (token) => {
            const times = token ? tokenTimes(token) : null;
            if (times) schedule(freshTokenDelayMs(times));
            else clearTimeout(timer);
        });
        return () => { clearTimeout(timer); unsub(); };
    }, []);

    // Manage connection reactively — using Zustand's imperative subscribe so that
    // token changes (silent refresh every ~4 min) never trigger a React re-render
    // of SocketProvider, preventing the Sidebar / ChatArea cascade.
    useEffect(() => {
        if (!socket) return;

        const connect = (token: string) => {
            if (socket.disconnected) socket.connect();
            else socket.emit('updateToken', { token });
        };

        // Apply current store state immediately
        const { accessToken, _hasHydrated } = useAuthStore.getState();
        if (_hasHydrated && accessToken) socket.connect();

        // When hydration completes (fires once on app start)
        const unsubHydrated = useAuthStore.subscribe(
            (s) => s._hasHydrated,
            (hydrated) => {
                if (!hydrated) return;
                const token = useAuthStore.getState().accessToken;
                if (token) connect(token);
            },
        );

        // When accessToken changes (silent refresh, login, logout)
        const unsubToken = useAuthStore.subscribe(
            (s) => s.accessToken,
            (token) => {
                if (!useAuthStore.getState()._hasHydrated) return;
                if (token) connect(token);
                else socket.disconnect();
            },
        );

        return () => { unsubHydrated(); unsubToken(); };
    }, [socket]);

    useEffect(() => {
        if (!socket) return;

        const handlePushSubscription = () => {
            window.dispatchEvent(new Event('push-resubscribe'));
        };

        const handleTokenUpdated = async ({ success }: { success: boolean }) => {
            if (!success) {
                console.warn('[Socket] Token rejected, refreshing...');
                // refreshAccessToken stores the new token; the auth callback reads it.
                const newToken = await refreshAccessToken();
                if (newToken) socket.disconnect().connect();
            }
        };

        const handleConnectError = async (err: Error) => {
            // The next automatic reconnect calls the auth callback again; make sure
            // the store holds a usable token by then.
            if (/auth|unauthorized|token/i.test(err.message) && !useAuthStore.getState().accessToken) {
                await refreshAccessToken();
            }
        };

        socket.on('pushResubscribe', handlePushSubscription);
        socket.on('tokenUpdated',    handleTokenUpdated);
        socket.on('connect_error',   handleConnectError);

        return () => {
            socket.off('pushResubscribe', handlePushSubscription);
            socket.off('tokenUpdated',    handleTokenUpdated);
            socket.off('connect_error',   handleConnectError);
        };
    }, [socket]);

    return (
        <SocketContext.Provider value={socket}>
            {children}
        </SocketContext.Provider>
    );
}

export const useSocket = () => useContext(SocketContext);
