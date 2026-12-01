// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { ChatInput } from './ChatInput';

afterEach(cleanup);

function renderInput(extra: { notice?: string | null; sendError?: string | null }) {
    return render(
        <NextIntlClientProvider locale="en" messages={en}>
            <ChatInput
                canPost inputValue="my unsent text" replyTo={null} typingUsers={[]}
                isOnline socketConnected offlineQueueCount={0}
                onInputChange={vi.fn()} onSubmit={vi.fn()} onSetReplyTo={vi.fn()} notifyTyping={vi.fn()}
                {...extra}
            />
        </NextIntlClientProvider>,
    );
}

describe('ChatInput', () => {
    // Manual check after review fix 7: the failure notice replaced the input, hiding the kept text.
    it('a send error is shown above the input and keeps the typed text editable', () => {
        renderInput({ sendError: 'Could not encrypt' });
        expect(screen.getByText('Could not encrypt')).toBeTruthy();
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('my unsent text');
    });

    it('a blocking notice (no recipient devices) replaces the input', () => {
        renderInput({ notice: 'Peer has no devices' });
        expect(screen.getByText('Peer has no devices')).toBeTruthy();
        expect(screen.queryByRole('textbox')).toBeNull();
    });
});
