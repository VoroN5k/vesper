// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import ResetPasswordPage from './page';

const post = vi.fn();
let query = 'token=abc';
vi.mock('@/src/lib/axios', () => ({ default: { post: (...a: unknown[]) => post(...a) } }));
vi.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(query),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

afterEach(cleanup);
const r = en.auth.reset_password;

function renderPage(q: string) {
    query = q;
    render(<NextIntlClientProvider locale="en" messages={en}><ResetPasswordPage /></NextIntlClientProvider>);
}

describe('ResetPasswordPage', () => {
    it('says devices will be signed out and sends the new password with the token', async () => {
        post.mockResolvedValue({ data: {} });
        renderPage('token=abc');
        expect(document.body.textContent).toContain(r.subtitle);
        fireEvent.change(screen.getByLabelText(r.password_label), { target: { value: 'newpass1' } });
        fireEvent.change(screen.getByLabelText(r.confirm_label), { target: { value: 'newpass1' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: r.submit })); });
        expect(post).toHaveBeenCalledWith('/auth/reset-password', { token: 'abc', newPassword: 'newpass1' });
    });

    it('a link without a token shows the error owl and a way to ask for a new one', () => {
        renderPage('');
        expect(screen.getByText(r.invalid_link)).toBeTruthy();
        expect(document.querySelector('[data-mood="error"]')).toBeTruthy();
        expect(screen.getByRole('link', { name: r.request_new }).getAttribute('href')).toBe('/auth/forgot-password');
        expect(screen.queryByLabelText(r.password_label)).toBeNull();
    });
});
