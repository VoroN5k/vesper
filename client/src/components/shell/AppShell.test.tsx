// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { Conversation } from '@/src/types/conversation.types';
import type { NavState } from '@/src/lib/ui/navState';
import { AppShell } from './AppShell';
import { TabBar } from './TabBar';
import { useHeaderSlot } from './DesktopPanel';
import { useInstantNav } from './instantNav';

// Controllable matchMedia: `desktop` decides whether (min-width: 768px) matches.
let desktop = false;
const listeners = new Set<() => void>();
beforeEach(() => {
    desktop = false;
    listeners.clear();
    vi.stubGlobal('matchMedia', (query: string) => ({
        get matches() { return query.includes('min-width: 768px') ? desktop : false; },
        media: query,
        addEventListener: (_: string, cb: () => void) => listeners.add(cb),
        removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
        addListener: (cb: () => void) => listeners.add(cb),
        removeListener: (cb: () => void) => listeners.delete(cb),
    }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setDesktop(v: boolean) {
    desktop = v;
    act(() => { listeners.forEach(cb => cb()); });
}

const conv = { id: 5, name: 'Bob' } as Conversation;

// A screen header: on desktop it hosts the ☰ menu button.
function ListStub() {
    return <div>{useHeaderSlot()}CHAT LIST</div>;
}

function shell(nav: NavState, openConv: Conversation | null, onNavigate = vi.fn(), instant = false) {
    return (
        <NextIntlClientProvider locale="en" messages={en}>
            <AppShell
                nav={nav} onNavigate={onNavigate} onBack={vi.fn()} openConv={openConv} instant={instant}
                pendingRequestsCount={0} unreadTotal={0}
                renderChatList={() => <ListStub />}
                renderContacts={() => <div>CONTACTS</div>}
                renderSettings={() => <div>SETTINGS</div>}
                renderChat={(c) => <div>CHAT {c.name}</div>}
                renderEmptyChat={() => <div>EMPTY</div>}
            />
        </NextIntlClientProvider>
    );
}

function renderShell(nav: NavState, openConv: Conversation | null, onNavigate = vi.fn()) {
    return render(shell(nav, openConv, onNavigate));
}

// A touch drag on `el` from (x0, y) by (dx, dy), in 4 moves, 16 ms apart (slow unless `fast`).
function drag(el: Element, x0: number, dx: number, dy = 0, fast = false) {
    const step = fast ? 4 : 40;
    let t = 1000;
    const ev = (type: string, x: number, y: number) => {
        fireEvent[type as 'pointerDown'](el, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: x, clientY: y, timeStamp: t });
    };
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    ev('pointerDown', x0, 300);
    for (let i = 1; i <= 4; i++) { t += step; ev('pointerMove', x0 + (dx * i) / 4, 300 + (dy * i) / 4); }
    ev('pointerUp', x0 + dx, 300 + dy);
    vi.mocked(performance.now).mockRestore();
}

describe('AppShell', () => {
    it('mobile list shows the list and the tab bar', () => {
        renderShell({ tab: 'chats', convId: null, section: null }, null);
        expect(screen.queryByText('CHAT LIST')).not.toBeNull();
        expect(screen.queryByRole('navigation')).not.toBeNull();
    });

    it('mobile open chat shows the chat without the tab bar', () => {
        renderShell({ tab: 'chats', convId: 5, section: null }, conv);
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
        expect(screen.queryByRole('navigation')).toBeNull();
    });

    it('desktop shows the list and the chat side by side', () => {
        desktop = true;
        renderShell({ tab: 'chats', convId: 5, section: null }, conv);
        expect(screen.queryByText('CHAT LIST')).not.toBeNull();
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
    });

    it('desktop without an open chat shows the empty chat', () => {
        desktop = true;
        renderShell({ tab: 'contacts', convId: null, section: null }, null);
        expect(screen.queryByText('CONTACTS')).not.toBeNull();
        expect(screen.queryByText('EMPTY')).not.toBeNull();
    });

    it('crossing the breakpoint keeps the open chat', () => {
        renderShell({ tab: 'chats', convId: 5, section: null }, conv);
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
        setDesktop(true);
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
        setDesktop(false);
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
    });

    it('desktop settings tab keeps the open chat on the right', () => {
        desktop = true;
        renderShell({ tab: 'settings', convId: 5, section: null }, conv);
        expect(screen.queryByText('SETTINGS')).not.toBeNull();
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
    });

    it('desktop ☰ → Contacts keeps the open chat', () => {
        desktop = true;
        const onNavigate = vi.fn();
        renderShell({ tab: 'chats', convId: 5, section: null }, conv, onNavigate);
        fireEvent.click(screen.getByRole('button', { name: en.shell.menu }));
        fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(en.shell.tabs.contacts) }));
        expect(onNavigate).toHaveBeenCalledWith({ tab: 'contacts', convId: 5, section: null });
    });

    it('mobile open chat over the settings tab shows the chat', () => {
        renderShell({ tab: 'settings', convId: 5, section: null }, conv);
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
        expect(screen.queryByRole('navigation')).toBeNull();
    });

    it('desktop panel can be resized with the keyboard and remembers the width', () => {
        desktop = true;
        localStorage.removeItem('vesper-sidebar-width-v2');
        renderShell({ tab: 'chats', convId: null, section: null }, null);
        const handle = screen.getByRole('separator');
        expect(handle.getAttribute('tabindex')).toBe('0');
        expect(handle.getAttribute('aria-valuenow')).toBe('360');
        expect(handle.getAttribute('aria-valuemin')).toBe('300');
        expect(handle.getAttribute('aria-valuemax')).toBe('480');
        fireEvent.keyDown(handle, { key: 'ArrowRight' });
        expect(handle.getAttribute('aria-valuenow')).toBe('376');
        expect(localStorage.getItem('vesper-sidebar-width-v2')).toBe('376');
        fireEvent.keyDown(handle, { key: 'ArrowLeft' });
        expect(handle.getAttribute('aria-valuenow')).toBe('360');
    });

    it('mobile Back keeps the chat on screen while it slides out', () => {
        const view = renderShell({ tab: 'chats', convId: 5, section: null }, conv);
        view.rerender(shell({ tab: 'chats', convId: null, section: null }, null));
        expect(screen.queryByText('CHAT Bob')).not.toBeNull();
    });

    it('mobile Back the browser already animated (iOS swipe) removes the chat at once', async () => {
        const view = renderShell({ tab: 'chats', convId: 5, section: null }, conv);
        view.rerender(shell({ tab: 'chats', convId: null, section: null }, null, vi.fn(), true));
        await act(async () => { await new Promise(r => setTimeout(r, 50)); });
        expect(screen.queryByText('CHAT Bob')).toBeNull();
    });

    it('a tab change fades the old screen out', () => {
        const view = renderShell({ tab: 'settings', convId: null, section: null }, null);
        view.rerender(shell({ tab: 'chats', convId: null, section: null }, null));
        expect(screen.queryByText('SETTINGS')).not.toBeNull();
    });

    it('a tab change the browser already animated swaps the screen at once', async () => {
        const view = renderShell({ tab: 'settings', convId: null, section: null }, null);
        view.rerender(shell({ tab: 'chats', convId: null, section: null }, null, vi.fn(), true));
        await act(async () => { await new Promise(r => setTimeout(r, 50)); });
        expect(screen.queryByText('SETTINGS')).toBeNull();
        expect(screen.queryByText('CHAT LIST')).not.toBeNull();
    });

    describe('mobile swipes', () => {
        beforeEach(() => { Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 }); });
        const list = () => screen.getByText('CHAT LIST');

        it('swiping left from Chats past 30 % opens Settings', () => {
            const nav = vi.fn();
            renderShell({ tab: 'chats', convId: null, section: null }, null, nav);
            drag(list(), 300, -150);
            expect(nav).toHaveBeenCalledWith({ tab: 'settings', convId: null, section: null });
        });

        it('swiping right from Chats opens Contacts', () => {
            const nav = vi.fn();
            renderShell({ tab: 'chats', convId: null, section: null }, null, nav);
            drag(list(), 100, 150);
            expect(nav).toHaveBeenCalledWith({ tab: 'contacts', convId: null, section: null });
        });

        it('a short slow swipe does nothing', () => {
            const nav = vi.fn();
            renderShell({ tab: 'chats', convId: null, section: null }, null, nav);
            drag(list(), 300, -60);
            expect(nav).not.toHaveBeenCalled();
        });

        it('a swipe from the screen edge does nothing', () => {
            const nav = vi.fn();
            renderShell({ tab: 'chats', convId: null, section: null }, null, nav);
            drag(list(), 10, 200);
            expect(nav).not.toHaveBeenCalled();
        });

        it('a vertical drag does nothing', () => {
            const nav = vi.fn();
            renderShell({ tab: 'chats', convId: null, section: null }, null, nav);
            drag(list(), 200, -40, 160);
            expect(nav).not.toHaveBeenCalled();
        });

        it('a swipe inside [data-swipe-ignore] does nothing', () => {
            const nav = vi.fn();
            render(
                <NextIntlClientProvider locale="en" messages={en}>
                    <AppShell nav={{ tab: 'chats', convId: null, section: null }} onNavigate={nav} onBack={vi.fn()} openConv={null}
                              pendingRequestsCount={0} unreadTotal={0}
                              renderChatList={() => <div data-swipe-ignore>CHIPS</div>}
                              renderContacts={() => null} renderSettings={() => null}
                              renderChat={() => null} renderEmptyChat={() => null} />
                </NextIntlClientProvider>,
            );
            drag(screen.getByText('CHIPS'), 300, -200);
            expect(nav).not.toHaveBeenCalled();
        });

        it('swiping right on Contacts (first tab) does nothing', () => {
            const nav = vi.fn();
            renderShell({ tab: 'contacts', convId: null, section: null }, null, nav);
            drag(screen.getByText('CONTACTS'), 100, 200);
            expect(nav).not.toHaveBeenCalled();
        });

        it('no tab swipe inside a settings section', () => {
            const nav = vi.fn();
            renderShell({ tab: 'settings', convId: null, section: 'devices' }, null, nav);
            drag(screen.getByText('SETTINGS'), 100, 200);
            expect(nav).not.toHaveBeenCalled();
        });

        it('swiping an open chat right past 30 % goes back; a tab swipe does not happen', async () => {
            const nav = vi.fn();
            const back = vi.fn();
            render(
                <NextIntlClientProvider locale="en" messages={en}>
                    <AppShell nav={{ tab: 'chats', convId: 5, section: null }} onNavigate={nav} onBack={back} openConv={conv}
                              pendingRequestsCount={0} unreadTotal={0}
                              renderChatList={() => <div>CHAT LIST</div>} renderContacts={() => null} renderSettings={() => null}
                              renderChat={(c) => <div>CHAT {c.name}</div>} renderEmptyChat={() => null} />
                </NextIntlClientProvider>,
            );
            drag(screen.getByText('CHAT Bob'), 100, 200);
            await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
            expect(nav).not.toHaveBeenCalled();
        });

        it('a short swipe on a chat, a left swipe and an edge swipe do not go back', () => {
            const back = vi.fn();
            render(
                <NextIntlClientProvider locale="en" messages={en}>
                    <AppShell nav={{ tab: 'chats', convId: 5, section: null }} onNavigate={vi.fn()} onBack={back} openConv={conv}
                              pendingRequestsCount={0} unreadTotal={0}
                              renderChatList={() => null} renderContacts={() => null} renderSettings={() => null}
                              renderChat={(c) => <div>CHAT {c.name}</div>} renderEmptyChat={() => null} />
                </NextIntlClientProvider>,
            );
            const chat = screen.getByText('CHAT Bob');
            drag(chat, 100, 60);
            drag(chat, 300, -200);
            drag(chat, 10, 250);
            expect(back).not.toHaveBeenCalled();
        });

        it('after a swipe back the chat is already off screen: it leaves at once, without a second slide', async () => {
            const back = vi.fn();
            function Harness() {
                const [open, setOpen] = useState(true);
                return (
                    <NextIntlClientProvider locale="en" messages={en}>
                        <AppShell nav={{ tab: 'chats', convId: open ? 5 : null, section: null }} onNavigate={vi.fn()}
                                  onBack={() => { back(); setOpen(false); }} openConv={open ? conv : null}
                                  pendingRequestsCount={0} unreadTotal={0}
                                  renderChatList={() => <div>CHAT LIST</div>} renderContacts={() => null} renderSettings={() => null}
                                  renderChat={(c) => <div>CHAT {c.name}</div>} renderEmptyChat={() => null} />
                    </NextIntlClientProvider>
                );
            }
            render(<Harness />);
            drag(screen.getByText('CHAT Bob'), 100, 250);
            await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
            await act(async () => { await new Promise(r => setTimeout(r, 50)); });
            expect(screen.queryByText('CHAT Bob')).toBeNull();
        });

        it('a drag inside a portal opened from the chat (image viewer, dialog, menu) does not go back', () => {
            const back = vi.fn();
            render(
                <NextIntlClientProvider locale="en" messages={en}>
                    <AppShell nav={{ tab: 'chats', convId: 5, section: null }} onNavigate={vi.fn()} onBack={back} openConv={conv}
                              pendingRequestsCount={0} unreadTotal={0}
                              renderChatList={() => null} renderContacts={() => null} renderSettings={() => null}
                              renderChat={() => <div>CHAT{createPortal(<div>PHOTO VIEWER</div>, document.body)}</div>}
                              renderEmptyChat={() => null} />
                </NextIntlClientProvider>,
            );
            drag(screen.getByText('PHOTO VIEWER'), 100, 250);
            expect(back).not.toHaveBeenCalled();
        });

        it('desktop has no swipes', () => {
            desktop = true;
            const nav = vi.fn();
            renderShell({ tab: 'chats', convId: null, section: null }, null, nav);
            drag(list(), 300, -200);
            expect(nav).not.toHaveBeenCalled();
        });
    });

    it.each([false, true])('screens read the browser-animated flag (desktop=%s)', (isDesktop) => {
        desktop = isDesktop;
        function Probe() { return <div>INSTANT {String(useInstantNav())}</div>; }
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <AppShell nav={{ tab: 'settings', convId: null, section: null }} onNavigate={vi.fn()} onBack={vi.fn()} openConv={null}
                          instant pendingRequestsCount={0} unreadTotal={0}
                          renderChatList={() => null} renderContacts={() => null} renderSettings={() => <Probe />}
                          renderChat={() => null} renderEmptyChat={() => null} />
            </NextIntlClientProvider>,
        );
        expect(screen.getByText('INSTANT true')).not.toBeNull();
    });

    it('mobile settings tab shows settings', () => {
        renderShell({ tab: 'settings', convId: null, section: null }, null);
        expect(screen.queryByText('SETTINGS')).not.toBeNull();
    });
});

describe('TabBar', () => {
    function renderBar(pending: number, unread: number) {
        return render(
            <NextIntlClientProvider locale="en" messages={en}>
                <TabBar tab="chats" pendingRequestsCount={pending} unreadTotal={unread} onSelect={vi.fn()} />
            </NextIntlClientProvider>,
        );
    }

    it('has three tabs in order', () => {
        renderBar(0, 0);
        const labels = screen.getAllByRole('button').map(b => b.textContent);
        expect(labels[0]).toContain('Contacts');
        expect(labels[1]).toContain('Chats');
        expect(labels[2]).toContain('Settings');
    });

    it('badges: pending requests on Contacts, unread on Chats, hidden at 0, 99+ above 99', () => {
        renderBar(3, 150);
        const [contacts, chats, settings] = screen.getAllByRole('button');
        expect(contacts.textContent).toContain('3');
        expect(chats.textContent).toContain('99+');
        expect(settings.textContent).toBe('Settings');
        cleanup();
        renderBar(0, 0);
        expect(screen.getAllByRole('button')[0].textContent).toBe('Contacts');
    });

    it('marks the active tab', () => {
        renderBar(0, 0);
        expect(screen.getAllByRole('button')[1].getAttribute('aria-current')).toBe('page');
    });
});
