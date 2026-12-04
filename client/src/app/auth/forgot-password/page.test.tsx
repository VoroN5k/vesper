// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import ForgotPasswordPage from './page';

const post = vi.fn();
vi.mock('@/src/lib/axios', () => ({ default: { post: (...a: unknown[]) => post(...a) } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

afterEach(cleanup);
const f = en.auth.forgot_password;

describe('ForgotPasswordPage', () => {
    it('sends the trimmed address and confirms', async () => {
        post.mockResolvedValue({ data: {} });
        render(<NextIntlClientProvider locale="en" messages={en}><ForgotPasswordPage /></NextIntlClientProvider>);
        fireEvent.change(screen.getByLabelText(f.email_label), { target: { value: ' a@example.test ' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: f.submit })); });
        expect(post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'a@example.test', locale: 'en' });
        expect(screen.getByText(f.success)).toBeTruthy();
    });

    it('an empty address asks for it in plain words', async () => {
        post.mockReset();
        render(<NextIntlClientProvider locale="en" messages={en}><ForgotPasswordPage /></NextIntlClientProvider>);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: f.submit })); });
        expect(post).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe(f.email_required);
    });
});
