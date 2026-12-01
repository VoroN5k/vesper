'use client';

import { useState, type ReactNode } from 'react';
import { AnimatePresence, MotionConfig, motion, useTransform } from 'framer-motion';
import type { Conversation } from '@/src/types/conversation.types';
import type { NavState, Tab } from '@/src/lib/ui/navState';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { Wallpaper } from '@/src/components/ui/Wallpaper';
import { DesktopPanel } from './DesktopPanel';
import { TabBar } from './TabBar';
import { InstantNavContext } from './instantNav';
import { screenWidth, useSwipeBack, useTabSwipe } from '@/src/hooks/useHorizontalSwipe';

export interface AppShellProps {
    nav: NavState;
    onNavigate: (next: NavState, mode?: 'push' | 'replace') => void;
    onBack: () => void;
    openConv: Conversation | null;
    /** The browser already animated this Back/Forward (iOS swipe): change screens without sliding. */
    instant?: boolean;
    pendingRequestsCount: number;
    unreadTotal: number;
    renderChatList: () => ReactNode;
    renderContacts: () => ReactNode;
    renderSettings: () => ReactNode;
    renderChat: (conv: Conversation) => ReactNode;
    renderEmptyChat: () => ReactNode;
}

// Motion tokens (spec §5.8): springs for things that move, short eases for fades.
const SLIDE = { type: 'spring', stiffness: 380, damping: 38, mass: 0.9 } as const;
const FADE = { duration: 0.18, ease: [0.4, 0, 0.2, 1] } as const;
const NONE = { duration: 0 } as const;

// The exit reads `instant` through AnimatePresence's `custom`: an exiting child keeps its old props.
const CHAT_SLIDE = {
    hidden: (instant: boolean) => ({ x: '100%', transition: instant ? NONE : SLIDE }),
    shown: { x: 0, transition: SLIDE },
};

const TAB_FADE = {
    hidden: (instant: boolean) => ({ opacity: 0, transition: instant ? NONE : FADE }),
    entering: { opacity: 0, y: 6 },
    shown: (instant: boolean) => ({ opacity: 1, y: 0, transition: instant ? NONE : FADE }),
};

function TabScreen({ tab, render, instant }: { tab: Tab; render: () => ReactNode; instant: boolean }) {
    return (
        <AnimatePresence mode="wait" initial={false} custom={instant}>
            <motion.div key={tab} className="absolute inset-0 flex flex-col"
                        variants={TAB_FADE} custom={instant}
                        initial={instant ? false : 'entering'} animate="shown" exit="hidden">
                {render()}
            </motion.div>
        </AnimatePresence>
    );
}

export function AppShell(props: AppShellProps) {
    const {
        nav, onNavigate, onBack, openConv, instant = false, pendingRequestsCount, unreadTotal,
        renderChatList, renderContacts, renderSettings, renderChat, renderEmptyChat,
    } = props;
    const isDesktop = useIsDesktop();
    // The chat keeps rendering while it slides out after Back.
    const [lastConv, setLastConv] = useState<Conversation | null>(openConv);
    if (openConv && openConv !== lastConv) setLastConv(openConv);

    const renderTab = () => nav.tab === 'contacts' ? renderContacts()
        : nav.tab === 'settings' ? renderSettings()
        : renderChatList();

    // Switching tabs keeps the open chat (desktop: it stays on the right, spec §5.3). On mobile the
    // tab bar is hidden under an open chat, so this only runs there with no chat open.
    const selectTab = (tab: Tab) => {
        if (tab !== nav.tab) onNavigate({ tab, convId: nav.convId, section: null });
    };

    // Mobile swipes (spec §10): between tabs on the three tab screens, and right from a chat to go back.
    const chatOpen = openConv !== null;
    const tabSwipe = useTabSwipe({ tab: nav.tab, enabled: !isDesktop && !chatOpen && nav.section === null, onSwitch: selectTab });
    // A swipe back has already moved the chat off the screen: it then leaves (and the list returns)
    // without a second animation. Cleared when the next chat opens.
    const [swipedBack, setSwipedBack] = useState(false);
    const [wasOpen, setWasOpen] = useState(chatOpen);
    if (chatOpen !== wasOpen) {
        setWasOpen(chatOpen);
        if (chatOpen) setSwipedBack(false);
    }
    const swipeBack = useSwipeBack({ enabled: !isDesktop && chatOpen, onBack: () => { setSwipedBack(true); onBack(); } });
    const still = instant || swipedBack;
    // The list under a chat being swiped away comes back from its -25 % parallax with the finger.
    const parallax = useTransform(swipeBack.x, v => `${(v / screenWidth()) * 25}%`);

    if (isDesktop) {
        return (
            <InstantNavContext.Provider value={instant}><MotionConfig reducedMotion="user">
                <div className="relative h-full flex gap-2 p-2 overflow-hidden">
                    <Wallpaper />
                    <DesktopPanel tab={nav.tab} pendingRequestsCount={pendingRequestsCount} onSelectTab={selectTab}>
                        <div className="relative flex-1 min-h-0">
                            <TabScreen tab={nav.tab} render={renderTab} instant={instant} />
                        </div>
                    </DesktopPanel>
                    <section className="relative flex-1 min-w-0 flex">
                        {openConv ? renderChat(openConv) : renderEmptyChat()}
                    </section>
                </div>
            </MotionConfig></InstantNavContext.Provider>
        );
    }

    return (
        <InstantNavContext.Provider value={instant}><MotionConfig reducedMotion="user">
            <div className="relative h-full overflow-hidden" style={{ background: 'var(--bg-surface)' }}>
                {/* Tab layer: stays mounted under an open chat so its scroll position survives. */}
                <motion.div className="absolute inset-0"
                            animate={chatOpen ? { x: '-25%', opacity: 0.6 } : { x: 0, opacity: 1 }}
                            transition={still ? NONE : SLIDE}
                            inert={chatOpen}
                            aria-hidden={chatOpen || undefined}>
                    <motion.div className="absolute inset-0" style={{ x: chatOpen ? parallax : tabSwipe.x, touchAction: 'pan-y' }}
                                {...tabSwipe.handlers}>
                        <TabScreen tab={nav.tab} render={renderTab} instant={instant} />
                    </motion.div>
                    {!chatOpen && (
                        <TabBar tab={nav.tab} pendingRequestsCount={pendingRequestsCount}
                                unreadTotal={unreadTotal} onSelect={selectTab} dragX={tabSwipe.x} />
                    )}
                </motion.div>

                <AnimatePresence initial={false} custom={still}>
                    {chatOpen && lastConv && (
                        <motion.div key="chat" className="absolute inset-0 flex"
                                    variants={CHAT_SLIDE} custom={still}
                                    initial="hidden" animate="shown" exit="hidden">
                            <motion.div className="absolute inset-0 flex"
                                        style={{ x: swipeBack.x, touchAction: 'pan-y', boxShadow: '-12px 0 32px rgba(0,0,0,0.35)' }}
                                        {...swipeBack.handlers}>
                                <Wallpaper />
                                <div className="relative flex-1 min-w-0 flex">{renderChat(lastConv)}</div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </MotionConfig></InstantNavContext.Provider>
    );
}
