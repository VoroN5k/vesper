// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { Conversation } from '@/src/types/conversation.types';
import { ConvRow } from './ConvRow';

afterEach(cleanup);

const base = {
    id: 1, type: 'DIRECT', name: 'Bob', avatarUrl: null, description: null, myRole: 'MEMBER',
    members: [], updatedAt: '2026-12-01T10:00:00Z', isOnline: false, unreadCount: 0,
    lastMessage: { id: 9, content: 'see you', senderId: 2, createdAt: '2026-12-01T10:00:00Z', fileUrl: null },
} as unknown as Conversation;

function renderRow(conv: Partial<Conversation>, selected = false) {
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ConvRow conv={{ ...base, ...conv } as Conversation} isSelected={selected} isSaved={false}
                     onOpen={vi.fn()} onMenu={vi.fn()} />
        </NextIntlClientProvider>,
    );
}

describe('ConvRow', () => {
    it('shows name, preview and unread badge', () => {
        renderRow({ unreadCount: 14 });
        expect(screen.getByText('Bob')).toBeTruthy();
        expect(screen.getByText('see you')).toBeTruthy();
        expect(screen.getByTestId('unread').textContent).toBe('14');
    });

    it('no badge without unread messages', () => {
        renderRow({});
        expect(screen.queryByTestId('unread')).toBeNull();
    });

    it('online dot only when online', () => {
        renderRow({ isOnline: true });
        expect(screen.queryByTestId('online')).not.toBeNull();
        cleanup();
        renderRow({ isOnline: false });
        expect(screen.queryByTestId('online')).toBeNull();
    });

    it('marks the selected row', () => {
        renderRow({}, true);
        expect(screen.getByRole('button', { name: /Bob/ }).getAttribute('aria-current')).toBe('true');
    });

    it('shows 99+ for large unread counts', () => {
        renderRow({ unreadCount: 250 });
        expect(screen.getByTestId('unread').textContent).toBe('99+');
    });
});
