// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import type { CallPayload } from '@/src/lib/v4/payload';
import { CallBubble, formatCallDuration } from './CallBubble';

afterEach(cleanup);

const show = (call: Omit<CallPayload, 'v' | 't'>, isMe: boolean) => render(
    <NextIntlClientProvider locale="en" messages={en}>
        <CallBubble call={{ v: 1, t: 'call', ...call }} isMe={isMe} />
    </NextIntlClientProvider>,
);

describe('CallBubble', () => {
    it('the caller sees an outgoing call with its length', () => {
        show({ kind: 'audio', outcome: 'answered', dur: 73 }, true);
        expect(screen.getByText('Outgoing call')).toBeTruthy();
        expect(screen.getByText('1:13')).toBeTruthy();
    });

    it('the other side sees an incoming video call', () => {
        show({ kind: 'video', outcome: 'answered', dur: 5 }, false);
        expect(screen.getByText('Incoming video call')).toBeTruthy();
    });

    it('an unanswered call is "cancelled" for the caller and "missed" for the other side', () => {
        show({ kind: 'audio', outcome: 'missed' }, true);
        expect(screen.getByText('Cancelled call')).toBeTruthy();
        cleanup();
        show({ kind: 'audio', outcome: 'missed' }, false);
        expect(screen.getByText('Missed call')).toBeTruthy();
    });

    it('declined and busy', () => {
        show({ kind: 'audio', outcome: 'declined' }, false);
        expect(screen.getByText('Declined call')).toBeTruthy();
        cleanup();
        show({ kind: 'audio', outcome: 'busy' }, true);
        expect(screen.getByText('Line busy')).toBeTruthy();
    });

    it('formats durations', () => {
        expect(formatCallDuration(0)).toBe('0:00');
        expect(formatCallDuration(59)).toBe('0:59');
        expect(formatCallDuration(3600 + 62)).toBe('1:01:02');
    });
});
