// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { Conversation } from '@/src/types/conversation.types';
import { ChatHeader } from './ChatHeader';

vi.mock('@/src/lib/axios', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock('@/src/lib/cryptoDb', () => ({ loadLatestPayload: vi.fn(async () => null) }));

afterEach(cleanup);

const conv = {
    id: 5, type: 'DIRECT', name: 'bob', isOnline: true, unreadCount: 0,
    members: [{ userId: 1, role: 'MEMBER', user: { id: 1, nickname: 'alice' } }, { userId: 2, role: 'MEMBER', user: { id: 2, nickname: 'bob' } }],
} as unknown as Conversation;

async function renderHeader(unreadOthers: number) {
    render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ChatHeader conversation={conv} currentUser={{ id: 1, nickname: 'alice' }} isSearchOpen={false} showMedia={false}
                        onToggleSearch={vi.fn()} onToggleMedia={vi.fn()} onBack={vi.fn()} unreadOthers={unreadOthers} />
        </NextIntlClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: en.chatHeader.back })).toBeTruthy());
    return screen.getByRole('button', { name: en.chatHeader.back });
}

describe('ChatHeader', () => {
    it('back shows the unread count of the other chats', async () => {
        expect((await renderHeader(7)).textContent).toContain('7');
    });

    it('no badge at 0', async () => {
        expect((await renderHeader(0)).textContent).toBe('');
    });

    it('99+ above 99', async () => {
        expect((await renderHeader(150)).textContent).toContain('99+');
    });

    it('name and status are shown', async () => {
        await renderHeader(0);
        expect(screen.getByText('bob')).toBeTruthy();
        expect(screen.getByText(en.chatHeader.online)).toBeTruthy();
    });
});
