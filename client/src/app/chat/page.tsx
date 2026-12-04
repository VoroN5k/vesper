'use client';

import { useEffect, useState } from 'react';
import { useNavState }             from '@/src/hooks/useNavState';
import { useOpenConversation }     from '@/src/hooks/useOpenConversation';
import { AppShell }                from '@/src/components/shell/AppShell';
import { useFaviconBadge }         from '@/src/hooks/useFaviconBadge';
import { useIsDesktop }            from '@/src/hooks/useIsDesktop';
import { ChatListScreen }          from '@/src/components/chatlist/ChatListScreen';
import { SettingsScreen }          from '@/src/components/settings/SettingsScreen';
import type { CallStatus } from '@/src/hooks/useWebRTC';
import { useAuthStore }           from '@/src/store/useAuthStore';
import { useSocket }              from '@/src/context/SocketContext';
import { useConversations }       from '@/src/hooks/useConversations';
import { useFriends }             from '@/src/hooks/useFriends';
import { usePushNotifications }   from '@/src/hooks/usePushNotifications';
import api, { refreshAccessToken } from '@/src/lib/axios';
import { jwtDecode }              from 'jwt-decode';
import { Bell, X } from 'lucide-react';
import { useTranslations }         from 'next-intl';
import { ContactsScreen }          from '@/src/components/contacts/ContactsScreen';
import { openDirect }              from '@/src/lib/ui/openDirect';
import { useToast }                from '@/src/components/ui/Toast';
import ChatArea                   from '@/src/components/chat/ChatArea';
import { Conversation }           from '@/src/types/conversation.types';
import { useWebRTC }              from '@/src/hooks/useWebRTC';
import { useCallRecordSender }    from '@/src/hooks/useCallRecordSender';
import { useMessaging }           from '@/src/hooks/useMessaging';
import { IncomingCallModal }      from '@/src/components/call/IncomingCallModal';
import { ActiveCallOverlay }      from '@/src/components/call/ActiveCallOverlay';
import { useAccount }             from '@/src/hooks/useAccount';
import { AccountGate }            from '@/src/components/account/AccountGate';
import { AccountDone }            from '@/src/components/account/AccountDone';
import { shouldShowDone }         from '@/src/lib/ui/accountDone';
import { ApprovalPrompt }         from '@/src/components/account/ApprovalPrompt';
import { useIsClient }           from '@/src/hooks/useIsClient';
import {ReportButton} from "@/src/components/chat/ReportModal";

export default function ChatPage() {
    const t = useTranslations();
    const { user, logout, _hasHydrated } = useAuthStore();
    const socket = useSocket();
    const account = useAccount();
    const toast = useToast();

    const { nav, push, replace, back, instant } = useNavState();
    const isDesktop = useIsDesktop();
    // `user` defaults to null (never undefined), so the old "loaded" flag only ever
    // meant "mounted on the client"; derive it without an effect.
    const isLoaded = useIsClient();
    const [showBanner,        setShowBanner]        = useState(false);
    const [serverWaking,      setServerWaking]      = useState(false);
    // "All set" after the setup or new-device screens, once per page load (lib/ui/accountDone.ts).
    const [seenGate,          setSeenGate]          = useState(false);
    const [doneDismissed,     setDoneDismissed]     = useState(false);

    useEffect(() => {
        if (!_hasHydrated) return;

        const token = useAuthStore.getState().accessToken;
        const isStale = !token || (() => {
            try {
                const { exp } = jwtDecode<{ exp: number }>(token);
                return exp * 1000 < Date.now();
            } catch { return true; }
        })();

        if (isStale) {
            setServerWaking(true);
            refreshAccessToken()
                .then(t => { if (!t) window.location.assign('/auth/login'); })
                .finally(() => setServerWaking(false));
        }
    }, [_hasHydrated]);

    useEffect(() => {
        const handleVisible = async () => {
            if (document.visibilityState !== 'visible') return;
            const token = useAuthStore.getState().accessToken;
            if (!token) return;
            try {
                const { exp } = jwtDecode<{ exp: number }>(token);
                if (exp * 1000 < Date.now() + 60_000) {
                    await refreshAccessToken();
                }
            } catch {
                await refreshAccessToken();
            }
        };

        document.addEventListener('visibilitychange', handleVisible);
        return () => document.removeEventListener('visibilitychange', handleVisible);
    }, []);

    // The open chat comes from the URL (`/chat?c=<id>`) and must be one of the user's own chats.
    const [openConvId, setOpenConvId] = useState<number | undefined>(undefined);
    const {
        conversations, isLoading: convsLoading, hasLoaded: convsLoaded, hasMore: convsHasMore,
        markConversationRead,
        addConversation, updateConversation,
    } = useConversations(socket, openConvId);
    const openConv = useOpenConversation(nav, conversations,
        { loading: convsLoading, hasLoaded: convsLoaded, hasMore: convsHasMore }, replace);
    if ((openConv?.id) !== openConvId) setOpenConvId(openConv?.id);

    useEffect(() => {
        if (openConv) markConversationRead(openConv.id);
    }, [openConv?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- mark once per opened chat

    const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCount ?? 0), 0);
    useFaviconBadge(totalUnread);

    const {
        friends, pendingRequests,
        respondToRequest, removeFriend, sendRequest,
    } = useFriends(socket);

    // The caller writes a record of each call into its chat ("Outgoing call · 1:13").
    const sendCallRecord = useCallRecordSender(socket, useMessaging(), conversations);
    const {
        callState, localStream, remoteStream,
        isMuted, isCameraOff, isScreenSharing, remoteScreenSharing,
        startCall, acceptCall, rejectCall, endCall,
        toggleMute, toggleCamera, toggleScreenShare,
    } = useWebRTC(socket, user?.id, sendCallRecord);

    const { isSupported, permission, requestPermission } = usePushNotifications(!!user);

    useEffect(() => {
        if (!isSupported) return;
        const dismissed = localStorage.getItem('push-banner-dismissed');
        if (dismissed) return;
        const t = setTimeout(() => {
            if (Notification.permission === 'default') setShowBanner(true);
        }, 3000);
        return () => clearTimeout(t);
    }, [isSupported]);

    useEffect(() => {
        let tid: ReturnType<typeof setTimeout>;
        const schedule = (token: string | null) => {
            clearTimeout(tid);
            if (!token) return;
            try {
                const { exp } = jwtDecode<{ exp: number }>(token);
                const delay   = Math.max(exp * 1000 - Date.now() - 60_000, 5_000);
                tid = setTimeout(() => refreshAccessToken(), delay);
            } catch {}
        };
        schedule(useAuthStore.getState().accessToken);
        const unsub = useAuthStore.subscribe((s) => s.accessToken, (t) => schedule(t));
        return () => { clearTimeout(tid); unsub(); };
    }, []);

    const handleLogout = async () => {
        try { await api.post('/auth/logout'); } catch {}
        sessionStorage.removeItem('freshLogin');
        logout();
        localStorage.removeItem('auth-storage');
        window.location.assign('/auth/login');
    };

    const handleSelectConversation = (conv: Conversation) => {
        push({ tab: 'chats', convId: conv.id, section: null });
    };

    const openChatWith = async (userId: number, target: { nickname: string; avatarUrl?: string | null; isOnline?: boolean }) => {
        if (!user) return;
        try {
            const { conv, created } = await openDirect({ targetUserId: userId, targetUser: target, conversations, currentUserId: user.id, socket });
            if (created) addConversation(conv);
            handleSelectConversation(conv);
        } catch {
            toast(t('toast.open_chat_failed'));
        }
    };

    if (!isLoaded) return null;

    const gateKind = account.state.kind;
    if (!seenGate && (gateKind === 'needs-setup' || gateKind === 'needs-keys')) setSeenGate(true);
    if (shouldShowDone(seenGate, gateKind) && !doneDismissed) {
        return <AccountDone onContinue={() => setDoneDismissed(true)} />;
    }

    // Until this device has the account keys (setup, approval or recovery code), show the
    // account screens instead of the chat (M2 design §8).
    if (account.state.kind !== 'ready') {
        return (
            <AccountGate
                state={account.state} approval={account.approval} approvalFailed={account.approvalFailed}
                onCreateKeys={account.createKeys} onUnlock={account.unlock}
                onStartApproval={account.startApproval} onCancelApproval={account.cancelApproval}
                onRetry={account.retry} onLogout={handleLogout}
            />
        );
    }

    // Fixed to the screen, not 100dvh. The top inset is 0 with the 'black' status bar (layout.tsx) and
    // kept for browsers that draw under it; the bottom safe area is handled by the tab bar and the input.
    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden selection:bg-violet-500/30"
             style={{ paddingTop: 'env(safe-area-inset-top, 0px)', color: 'var(--text-1)', background: 'var(--bg-base)' }}>

            {serverWaking && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050505]/80 backdrop-blur-sm">
                    <div className="flex flex-col items-center gap-3 text-slate-400">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-violet-500" />
                        <p className="text-xs font-mono tracking-widest uppercase">
                            Connecting to server...
                        </p>
                    </div>
                </div>
            )}

            {showBanner && (
                <div className="relative z-50 flex items-center justify-between gap-3 px-6 py-3 bg-violet-600/10 border-b border-violet-500/20">
                    <div className="flex items-center gap-3">
                        <div className="p-1.5 rounded-full bg-violet-500/20 text-violet-400"><Bell size={16} /></div>
                        <span className="text-sm font-medium text-slate-200">
                            {t('notifications.banner')}
                        </span>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                        <button onClick={async () => { setShowBanner(false); await requestPermission(); }}
                                className="text-sm font-semibold text-violet-400 hover:text-violet-300 transition-colors cursor-pointer">
                            {t('notifications.enable')}
                        </button>
                        <button onClick={() => { setShowBanner(false); localStorage.setItem('push-banner-dismissed', '1'); }}
                                className="text-slate-500 hover:text-slate-300 transition-colors cursor-pointer p-1">
                            <X size={18} />
                        </button>
                    </div>
                </div>
            )}

            <div className="flex-1 min-h-0">
                <AppShell
                    nav={nav}
                    onNavigate={(next, mode) => (mode === 'replace' ? replace : push)(next)}
                    onBack={back}
                    openConv={openConv}
                    instant={instant}
                    pendingRequestsCount={pendingRequests.length}
                    unreadTotal={totalUnread}
                    renderChatList={() => (
                        <ChatListScreen
                            conversations={conversations}
                            loading={convsLoading && !convsLoaded}
                            currentUserId={user?.id}
                            selectedConvId={openConv?.id ?? null}
                            friends={friends}
                            socket={socket}
                            mobile={!isDesktop}
                            onOpen={handleSelectConversation}
                            onAdd={addConversation}
                            onUpdate={updateConversation}
                            onSendFriendRequest={sendRequest}
                            onRespondFriendRequest={respondToRequest}
                        />
                    )}
                    renderContacts={() => (
                        <ContactsScreen
                            friends={friends}
                            pendingRequests={pendingRequests}
                            mobile={!isDesktop}
                            onRespond={respondToRequest}
                            onRemove={removeFriend}
                            onSendRequest={sendRequest}
                            onOpenChat={(userId, target) => void openChatWith(userId, target)}
                        />
                    )}
                    renderSettings={() => (
                        <SettingsScreen
                            section={nav.section}
                            onOpenSection={(section) => push({ tab: 'settings', convId: nav.convId, section })}
                            onBack={back}
                            onLogout={handleLogout}
                            pushPermission={permission}
                            onTogglePush={isSupported ? requestPermission : undefined}
                        />
                    )}
                    renderChat={(conv) => (
                        <ChatArea
                            currentUser={user}
                            conversation={conv}
                            conversations={conversations}
                            socket={socket}
                            onConversationUpdate={updateConversation}
                            onMarkRead={(id) => markConversationRead(id)}
                            onStartCall={startCall}
                            onBack={back}
                            unreadOthers={totalUnread - (conv.unreadCount ?? 0)}
                        />
                    )}
                    renderEmptyChat={() => (
                        <ChatArea
                            currentUser={user}
                            conversation={null}
                            conversations={conversations}
                            socket={socket}
                        />
                    )}
                />
            </div>

            {callState.status === 'incoming' && callState.incomingData && (
                <IncomingCallModal data={callState.incomingData} onAccept={acceptCall} onReject={rejectCall} />
            )}

            {(['calling', 'connecting', 'active', 'ended'] as const satisfies readonly CallStatus[]).some(s => s === callState.status) && (
                <ActiveCallOverlay
                    callState={callState} localStream={localStream} remoteStream={remoteStream}
                    isMuted={isMuted} isCameraOff={isCameraOff} isScreenSharing={isScreenSharing}
                    remoteScreenSharing={remoteScreenSharing}
                    peerName={callState.incomingData?.callerName ?? conversations.find(c => c.id === callState.conversationId)?.name ?? 'Користувач'}
                    peerAvatar={callState.incomingData?.callerAvatar ?? conversations.find(c => c.id === callState.conversationId)?.avatarUrl ?? null}
                    onEnd={endCall} onToggleMute={toggleMute} onToggleCamera={toggleCamera}
                    onToggleScreenShare={toggleScreenShare}
                />
            )}

            <ApprovalPrompt socket={socket} onApprove={account.approveDevice} />
        </div>
    );
}