// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { FriendItem, Friendship } from '@/src/types/conversation.types';
import { ContactsScreen } from './ContactsScreen';

afterEach(cleanup);

const carol = { id: 3, nickname: 'carol', avatarUrl: null, isOnline: true };
const dave = { id: 4, nickname: 'dave', avatarUrl: null, isOnline: false };

function renderScreen(friends: FriendItem[], requests: Friendship[]) {
    const handlers = {
        onRespond: vi.fn(async () => {}), onRemove: vi.fn(async () => {}),
        onSendRequest: vi.fn(async () => {}), onOpenChat: vi.fn(),
    };
    render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ContactsScreen friends={friends} pendingRequests={requests} mobile {...handlers} />
        </NextIntlClientProvider>,
    );
    return handlers;
}

describe('ContactsScreen', () => {
    it('a pending request can be accepted or declined', () => {
        const h = renderScreen([], [{ id: 77, sender: dave } as unknown as Friendship]);
        expect(screen.getByText('dave')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
        expect(h.onRespond).toHaveBeenCalledWith(77, 'ACCEPTED');
        fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
        expect(h.onRespond).toHaveBeenCalledWith(77, 'DECLINED');
    });

    it('Message on a friend opens the chat', () => {
        const h = renderScreen([{ friendshipId: 1, friend: carol }], []);
        fireEvent.click(screen.getByRole('button', { name: 'Message' }));
        expect(h.onOpenChat).toHaveBeenCalledWith(3, carol);
    });

    it('shows the empty state without friends or requests', () => {
        renderScreen([], []);
        expect(screen.getByText(en.contacts.empty)).toBeTruthy();
    });
});
