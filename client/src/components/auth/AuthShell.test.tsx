// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { AuthShell } from './AuthShell';
import { AuthField } from './AuthField';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);

const withIntl = (ui: React.ReactNode) =>
    render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('AuthShell', () => {
    it('the brand links to the About page (the landing, also for signed-in visitors)', () => {
        withIntl(<AuthShell><p>body</p></AuthShell>);
        expect(screen.getByRole('link', { name: en.auth.common.brand_home }).getAttribute('href')).toBe('/about');
        expect(screen.getByText('body')).toBeTruthy();
    });

    it('shows the owl in the requested mood', () => {
        const { container } = withIntl(<AuthShell owl="sleep"><p>x</p></AuthShell>);
        expect(container.querySelector('[data-mood="sleep"]')).toBeTruthy();
    });
});

describe('AuthField', () => {
    it('a revealable password switches between hidden and shown', () => {
        withIntl(<AuthField label="Password" type="password" revealable />);
        const input = screen.getByLabelText('Password');
        expect(input.getAttribute('type')).toBe('password');
        fireEvent.click(screen.getByRole('button', { name: en.auth.common.show_password }));
        expect(input.getAttribute('type')).toBe('text');
        fireEvent.click(screen.getByRole('button', { name: en.auth.common.hide_password }));
        expect(input.getAttribute('type')).toBe('password');
    });

    it('shows the error as an alert', () => {
        withIntl(<AuthField label="Email" error="Email is required" />);
        expect(screen.getByRole('alert').textContent).toBe('Email is required');
    });
});
