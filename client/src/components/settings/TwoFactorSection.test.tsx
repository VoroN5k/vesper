// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/src/lib/axios', () => ({ default: { get, post: vi.fn() } }));

import { TwoFactorSection } from './TwoFactorSection';

afterEach(cleanup);

function renderSection() {
    render(<NextIntlClientProvider locale="en" messages={en}><TwoFactorSection /></NextIntlClientProvider>);
}

describe('TwoFactorSection', () => {
    it('a failed 2FA status request shows an error instead of an unhandled rejection', async () => {
        get.mockRejectedValueOnce(new Error('Network Error'));
        renderSection();
        expect(await screen.findByText(en.twoFactor.error_generic)).toBeTruthy();
    });

    it('shows the off state in English with no Recovery PIN mention and no Cyrillic', async () => {
        get.mockResolvedValueOnce({ data: { enabled: false } });
        renderSection();
        expect(await screen.findByText(en.twoFactor.status_off)).toBeTruthy();
        expect(screen.getByText(en.twoFactor.note)).toBeTruthy();
        const text = document.body.textContent ?? '';
        expect(text).not.toContain('Recovery PIN');
        expect(text).not.toMatch(/[Ѐ-ӿ]/);
    });
});
