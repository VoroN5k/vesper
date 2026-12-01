// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { ChatInput } from './ChatInput';

afterEach(cleanup);

function renderInput(extra: Partial<Parameters<typeof ChatInput>[0]>) {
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

    it('editing shows the edit bar with the original text', () => {
        renderInput({ editing: { messageId: 7, original: 'the old words' }, onCancelEdit: vi.fn() });
        expect(screen.getByText(en.input.editing)).toBeTruthy();
        expect(screen.getByText('the old words')).toBeTruthy();
    });

    it('✕ on the edit bar calls onCancelEdit', () => {
        const onCancelEdit = vi.fn();
        renderInput({ editing: { messageId: 7, original: 'x' }, onCancelEdit });
        fireEvent.click(screen.getByRole('button', { name: en.input.cancel_edit }));
        expect(onCancelEdit).toHaveBeenCalled();
    });

    it('the send button is labelled save while editing', () => {
        renderInput({ editing: { messageId: 7, original: 'x' }, onCancelEdit: vi.fn() });
        expect(screen.getByRole('button', { name: en.input.save_edit })).toBeTruthy();
        expect(screen.queryByRole('button', { name: en.input.send })).toBeNull();
    });

    it('the send button is labelled send otherwise', () => {
        renderInput({});
        expect(screen.getByRole('button', { name: en.input.send })).toBeTruthy();
    });

    it('the send button uses the star accent', () => {
        renderInput({});
        expect(screen.getByRole('button', { name: en.input.send }).className).toContain('star-fill');
    });

    it('a reply to a message without a known sender uses the translated fallback name', () => {
        const replyTo = { id: 3, content: 'quoted', senderId: 9, conversationId: 5, createdAt: '2026-12-02T10:00:00Z', isRead: true };
        renderInput({ replyTo });
        expect(screen.getByText(en.input.unknown_sender)).toBeTruthy();
    });

    it('the mic and the send button have the same size, so the input does not grow when typing starts', () => {
        const size = (el: HTMLElement) => el.className.split(' ').filter(c => /^[wh]-/.test(c)).sort().join(' ');
        renderInput({ inputValue: '', richContent: true, onSetShowVoice: vi.fn() });
        const mic = size(screen.getByRole('button', { name: en.input.record_voice }));
        cleanup();
        renderInput({});
        expect(size(screen.getByRole('button', { name: en.input.send }))).toBe(mic);
    });

    // Telegram-like row: attach, mic and send are the same round 40 px buttons, so the row lines up.
    it('the attach button has the same size as the mic', () => {
        const size = (el: HTMLElement) => el.className.split(' ').filter(c => /^[wh]-/.test(c)).sort().join(' ');
        const ref = { current: null };
        renderInput({ inputValue: '', richContent: true, onSetShowVoice: vi.fn(), fileInputRef: ref, onFileSelect: vi.fn() });
        const mic = size(screen.getByRole('button', { name: en.input.record_voice }));
        expect(mic).toBe('h-10 w-10');
        expect(size(screen.getByRole('button', { name: en.input.attach }))).toBe(mic);
    });

    it('the text is at least 16 px on phones, so iOS does not zoom into the input', () => {
        renderInput({});
        expect(screen.getByRole('textbox').className).toContain('text-[16px]');
    });
});
