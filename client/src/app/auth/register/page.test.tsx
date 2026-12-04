// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import RegisterPage from './page';

const post = vi.fn();
const push = vi.fn();
vi.mock('@/src/lib/axios', () => ({ default: { post: (...a: unknown[]) => post(...a) } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

const r = en.auth.register;

beforeEach(() => { post.mockReset(); push.mockReset(); });
afterEach(cleanup);

function renderPage() {
    render(<NextIntlClientProvider locale="en" messages={en}><RegisterPage /></NextIntlClientProvider>);
}

async function fillAndSubmit() {
    fireEvent.change(screen.getByLabelText(r.nickname_label), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText(r.email_label), { target: { value: 'alice@example.test' } });
    fireEvent.change(screen.getByLabelText(r.password_label), { target: { value: 'passw0rd!' } });
    fireEvent.change(screen.getByLabelText(r.confirm_label), { target: { value: 'passw0rd!' } });
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: r.submit })); });
}

describe('RegisterPage', () => {
    it('shows every field on one screen', () => {
        renderPage();
        for (const label of [r.nickname_label, r.email_label, r.password_label, r.confirm_label]) {
            expect(screen.getByLabelText(label)).toBeTruthy();
        }
        expect(screen.queryByRole('button', { name: /next/i })).toBeNull();
    });

    it('sends the same payload as before and goes to verify-pending', async () => {
        post.mockResolvedValue({ data: {} });
        renderPage();
        await fillAndSubmit();
        expect(post).toHaveBeenCalledWith('/auth/register', {
            email: 'alice@example.test', password: 'passw0rd!', confirmPassword: 'passw0rd!',
            nickname: 'alice', tosAccepted: true, locale: 'en',
        });
        expect(push).toHaveBeenCalledWith('/auth/verify-pending?email=alice%40example.test');
    });

    it('a taken email shows the server message and keeps what was typed', async () => {
        const res = { status: 409, data: { message: 'Email taken' } } as AxiosResponse;
        post.mockRejectedValue(new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, res));
        renderPage();
        await fillAndSubmit();
        expect(await screen.findByText('Email taken')).toBeTruthy();
        expect((screen.getByLabelText(r.email_label) as HTMLInputElement).value).toBe('alice@example.test');
    });

    it('has no agent-style wording', () => {
        renderPage();
        expect(document.body.innerHTML.toLowerCase()).not.toContain('cipher');
    });
});
