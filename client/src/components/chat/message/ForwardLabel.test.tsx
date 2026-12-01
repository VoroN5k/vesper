// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import { ForwardBubble } from './ReplyForwardBubble';

afterEach(cleanup);

describe('forwarded label', () => {
    it('MessageItem shows the forwarded label', () => {
        render(<NextIntlClientProvider locale="en" messages={en}><ForwardBubble name="alice" isMe={false} /></NextIntlClientProvider>);
        expect(screen.getByText('Forwarded from alice')).toBeTruthy();
    });
});
