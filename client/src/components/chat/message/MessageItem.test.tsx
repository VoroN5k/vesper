// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { Message } from '@/src/types/conversation.types';
import { MessageItem, type MessageItemProps } from './MessageItem';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const msg = (over: Partial<Message> = {}): Message => ({
    id: 10, content: 'hello there', senderId: 2, conversationId: 5, createdAt: '2026-12-02T10:00:00Z',
    isRead: true, deletedAt: null, _payload: { v: 1, t: 'text', body: 'hello there' }, ...over,
});

function renderItem(over: Partial<MessageItemProps> = {}) {
    const props: MessageItemProps = {
        msg: msg(), prevMsg: null, nextMsg: null, currentUserId: 1, isGroup: false, isChannel: false,
        isSearchOpen: false, searchQuery: '', jumpTarget: null, firstUnreadId: null,
        msgRefsMap: { current: {} }, onRegisterRef: vi.fn(), onSetReplyTo: vi.fn(), onToggleReaction: vi.fn(),
        onOpenMenu: vi.fn(), menuOpen: false, canReply: true,
        selecting: false, selected: false, onToggleSelect: vi.fn(), entry: 'fade',
        ...over,
    };
    render(
        <NextIntlClientProvider locale="en" messages={en}>
            <MessageItem {...props} />
        </NextIntlClientProvider>,
    );
    const bubble = (screen.queryByText('hello there') ?? screen.getByText(en.message.deleted)).closest('[data-bubble]')!;
    return { props, bubble };
}

const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });

describe('MessageItem', () => {
    it('right-click opens the menu at the pointer', () => {
        const { props, bubble } = renderItem();
        fireEvent.contextMenu(bubble, { clientX: 50, clientY: 60 });
        expect(props.onOpenMenu).toHaveBeenCalledWith(props.msg, { clientX: 50, clientY: 60 });
    });

    it('double-click replies', () => {
        const { props, bubble } = renderItem();
        fireEvent.doubleClick(bubble);
        expect(props.onSetReplyTo).toHaveBeenCalledWith(props.msg);
    });

    it('a touch long-press opens the menu, and the ending click does nothing else', () => {
        vi.useFakeTimers();
        const { props, bubble } = renderItem();
        fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 30, clientY: 40 });
        act(() => { vi.advanceTimersByTime(460); });
        expect(props.onOpenMenu).toHaveBeenCalledWith(props.msg, { clientX: 30, clientY: 40 });
        fireEvent.pointerUp(bubble, { pointerType: 'touch' });
        fireEvent.click(bubble);
        expect(props.onSetReplyTo).not.toHaveBeenCalled();
        expect(props.onOpenMenu).toHaveBeenCalledTimes(1);
    });

    it('a deleted message has no menu', () => {
        const { props, bubble } = renderItem({ msg: msg({ deletedAt: '2026-12-02T10:01:00Z', _payload: undefined }) });
        fireEvent.contextMenu(bubble, { clientX: 1, clientY: 1 });
        expect(props.onOpenMenu).not.toHaveBeenCalled();
    });

    it('a left swipe past 64 px replies; a vertical drag does not', () => {
        const { props, bubble } = renderItem();
        fireEvent.touchStart(bubble, touch(200, 100));
        fireEvent.touchMove(bubble, touch(200, 160));
        fireEvent.touchEnd(bubble);
        expect(props.onSetReplyTo).not.toHaveBeenCalled();
        fireEvent.touchStart(bubble, touch(200, 100));
        fireEvent.touchMove(bubble, touch(170, 102));
        fireEvent.touchMove(bubble, touch(120, 103));
        fireEvent.touchEnd(bubble);
        expect(props.onSetReplyTo).toHaveBeenCalledWith(props.msg);
    });

    it('no swipe reply where the user cannot reply', () => {
        const { props, bubble } = renderItem({ canReply: false });
        fireEvent.touchStart(bubble, touch(200, 100));
        fireEvent.touchMove(bubble, touch(170, 102));
        fireEvent.touchMove(bubble, touch(120, 103));
        fireEvent.touchEnd(bubble);
        expect(props.onSetReplyTo).not.toHaveBeenCalled();
    });

    it('the last bubble of a run from one sender gets the tail corner', () => {
        const { bubble } = renderItem({ nextMsg: msg({ id: 11, senderId: 1 }) });
        expect(bubble.getAttribute('data-tail')).toBe('true');
        cleanup();
        const again = renderItem({ nextMsg: msg({ id: 11, senderId: 2 }) });
        expect(again.bubble.getAttribute('data-tail')).toBe('false');
    });

    it('the open menu lifts the bubble', () => {
        const { bubble } = renderItem({ menuOpen: true });
        expect(bubble.getAttribute('data-lifted')).toBe('true');
    });

    it('while selecting, a tap toggles the message and nothing else happens', () => {
        const { props, bubble } = renderItem({ selecting: true });
        fireEvent.click(bubble);
        fireEvent.contextMenu(bubble, { clientX: 5, clientY: 5 });
        fireEvent.doubleClick(bubble);
        expect(props.onToggleSelect).toHaveBeenCalledWith(props.msg);
        expect(props.onOpenMenu).not.toHaveBeenCalled();
        expect(props.onSetReplyTo).not.toHaveBeenCalled();
    });

    it('a selected message shows a checked box', () => {
        renderItem({ selecting: true, selected: true });
        expect(screen.getByRole('checkbox', { name: en.select.select_message }).getAttribute('aria-checked')).toBe('true');
    });

    it('a message sent from this device rises in with the star trail', () => {
        renderItem({ msg: msg({ senderId: 1 }), entry: 'star' });
        expect(document.querySelector('[data-evening-star]')).not.toBeNull();
    });

    it('other messages just fade in', () => {
        renderItem({ entry: 'fade' });
        expect(document.querySelector('[data-evening-star]')).toBeNull();
    });

    // Telegram-style: the time sits at the end of the last line of text instead of on its own line,
    // which made every one-line bubble almost twice as tall.
    it('a text bubble puts the time inline after the text, with a hidden spacer reserving its room', () => {
        const { bubble } = renderItem();
        const meta = bubble.querySelector('[data-meta="inline"]');
        expect(meta).not.toBeNull();
        const spacer = bubble.querySelector('[data-meta-spacer]');
        expect(spacer?.getAttribute('aria-hidden')).toBe('true');
        expect(screen.getByText('hello there').contains(spacer)).toBe(true);
    });

    // A long one-line reply quote (nowrap) gave the bubble's flex item a min-content width wider than
    // the row; incoming rows are row-reverse, so the bubble spilled off the left edge of the screen.
    it('the bubble column may shrink below a long reply quote (min-width 0)', () => {
        const { bubble } = renderItem({
            msg: msg({ replyTo: { id: 9, content: 'x'.repeat(300), sender: { id: 1, nickname: 'alice' }, deletedAt: null } as Message['replyTo'] }),
        });
        expect(bubble.parentElement!.className).toMatch(/\bmin-w-0\b/);
    });
});
