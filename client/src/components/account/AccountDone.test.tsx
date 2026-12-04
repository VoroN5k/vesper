// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { AccountDone } from './AccountDone';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
afterEach(cleanup);

describe('AccountDone', () => {
    it('a happy owl and a way into the chats', () => {
        const onContinue = vi.fn();
        const { container } = render(<NextIntlClientProvider locale="en" messages={en}>
            <AccountDone onContinue={onContinue} />
        </NextIntlClientProvider>);
        expect(container.querySelector('[data-mood="happy"]')).toBeTruthy();
        expect(screen.getByText(en.account.done_body)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: en.account.done_cta }));
        expect(onContinue).toHaveBeenCalled();
    });
});
