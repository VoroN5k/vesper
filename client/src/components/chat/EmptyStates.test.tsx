// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import { EmptyChat } from './EmptyChat';
import { EmptyChatList } from '@/src/components/chatlist/EmptyChatList';

afterEach(cleanup);
const withIntl = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('empty states', () => {
    it('no open chat: idle owl and an honest line about encryption', () => {
        const { container } = withIntl(<EmptyChat />);
        expect(container.querySelector('[data-mood="idle"]')).toBeTruthy();
        expect(screen.getByText(en.chat.empty_title)).toBeTruthy();
        expect(screen.getByText(en.chat.empty_body)).toBeTruthy();
    });

    it('no chats yet: sleeping owl', () => {
        const { container } = withIntl(<EmptyChatList />);
        expect(container.querySelector('[data-mood="sleep"]')).toBeTruthy();
        expect(screen.getByText(en.chatList.empty)).toBeTruthy();
    });
});
