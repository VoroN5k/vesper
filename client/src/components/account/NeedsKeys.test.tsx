// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { NeedsKeys } from './NeedsKeys';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AA') } }));

afterEach(cleanup);

const a = en.account;
const approval = {
    id: 'x', code: 'K4TP-9XMR', qrText: 'vesper-approve1:x:y',
    expiresAt: new Date(Date.now() + 120_000).toISOString(),
};

type P = Parameters<typeof NeedsKeys>[0];

function renderNeeds(over: Partial<P> = {}) {
    const props = {
        approval, approvalFailed: false,
        onStartApproval: vi.fn().mockResolvedValue(approval), onCancelApproval: vi.fn(),
        onUnlock: vi.fn(), onLogout: vi.fn(), ...over,
    } as P;
    render(<NextIntlClientProvider locale="en" messages={en}><NeedsKeys {...props} /></NextIntlClientProvider>);
    return props;
}

describe('NeedsKeys', () => {
    it('shows the short code in mono and names the real settings button', () => {
        renderNeeds();
        expect(screen.getByText('K4TP-9XMR').classList.contains('font-code')).toBe(true);
        expect(document.body.textContent).toContain(en.devices.approve_new);
    });

    it('a failed approval offers to start again and keeps the recovery link', () => {
        renderNeeds({ approval: null, approvalFailed: true });
        expect(screen.getByText(a.approval_failed)).toBeTruthy();
        expect(screen.getByRole('button', { name: a.restart })).toBeTruthy();
        expect(screen.getByRole('button', { name: a.use_recovery_key })).toBeTruthy();
    });

    it('unlocks with the recovery code in canonical form and explains a typo or a wrong code', async () => {
        const onUnlock = vi.fn().mockResolvedValueOnce('typo').mockResolvedValueOnce('bad_key');
        renderNeeds({ onUnlock });
        fireEvent.click(screen.getByRole('button', { name: a.use_recovery_key }));
        fireEvent.change(screen.getByLabelText(a.rk_label), { target: { value: 'abcd efgh' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: a.rk_submit })); });
        expect(onUnlock).toHaveBeenCalledWith('ABCD-EFGH');
        expect(screen.getByText(a.rk_typo)).toBeTruthy();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: a.rk_submit })); });
        expect(screen.getByText(a.rk_bad_key)).toBeTruthy();
    });
});
