// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import VerifyPendingPage from './page';

const post = vi.fn();
let query = '';
vi.mock('@/src/lib/axios', () => ({ default: { post: (...a: unknown[]) => post(...a) } }));
vi.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(query),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const v = en.auth.verify_pending;

beforeEach(() => { post.mockReset(); post.mockResolvedValue({ data: {} }); });
afterEach(cleanup);

function renderPage(q: string) {
    query = q;
    return render(<NextIntlClientProvider locale="en" messages={en}><VerifyPendingPage /></NextIntlClientProvider>);
}

describe('VerifyPendingPage', () => {
    it('waits with a sleeping owl and names the address', () => {
        const { container } = renderPage('email=a%40example.test');
        expect(container.querySelector('[data-mood="sleep"]')).toBeTruthy();
        expect(document.body.textContent).toContain('a@example.test');
    });

    it('an expired link shows the error state with the error owl', () => {
        const { container } = renderPage('error=invalid-token&email=a%40example.test');
        expect(screen.getByText(v.invalid_title)).toBeTruthy();
        expect(container.querySelector('[data-mood="error"]')).toBeTruthy();
    });

    it('resend posts the address', async () => {
        renderPage('error=invalid-token&email=a%40example.test');
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: v.resend })); });
        expect(post).toHaveBeenCalledWith('/auth/resend-verification', { email: 'a@example.test', locale: 'en' });
    });

    it('without an address, asks for it before resending', async () => {
        renderPage('error=invalid-token');
        fireEvent.change(screen.getByLabelText(v.email_label), { target: { value: 'b@example.test' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: v.resend })); });
        expect(post).toHaveBeenCalledWith('/auth/resend-verification', { email: 'b@example.test', locale: 'en' });
    });
});
