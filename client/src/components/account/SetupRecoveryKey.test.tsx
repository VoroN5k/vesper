// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { SetupRecoveryKey } from './SetupRecoveryKey';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);

const CODE = 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345';
const a = en.account;

async function renderSetup(commit = vi.fn().mockResolvedValue({ kind: 'ready' })) {
    const onCreateKeys = vi.fn().mockResolvedValue({ recoveryKey: CODE, commit });
    const view = render(<NextIntlClientProvider locale="en" messages={en}>
        <SetupRecoveryKey onCreateKeys={onCreateKeys} />
    </NextIntlClientProvider>);
    await screen.findByText(CODE);
    return { ...view, commit };
}

describe('SetupRecoveryKey', () => {
    it('shows the code in mono with copy, download and saved', async () => {
        const { container } = await renderSetup();
        expect(screen.getByText(CODE).classList.contains('font-code')).toBe(true);
        for (const name of [a.copy, a.download, a.setup_saved]) expect(screen.getByRole('button', { name })).toBeTruthy();
        expect(container.querySelector('[data-mood="idle"]')).toBeTruthy();
    });

    it('the retyped code is grouped as typed and committed in canonical form', async () => {
        const { commit } = await renderSetup();
        fireEvent.click(screen.getByRole('button', { name: a.setup_saved }));
        expect(screen.getByText(a.verify_title)).toBeTruthy();
        const field = screen.getByLabelText(a.setup_retype_label) as HTMLInputElement;
        fireEvent.change(field, { target: { value: 'abcdefghjkmnpqrstvwxyz012345' } });
        expect(field.value).toBe(CODE);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: a.continue })); });
        expect(commit).toHaveBeenCalledWith(CODE);
    });

    it('a mismatch says so and the code can be shown again', async () => {
        await renderSetup(vi.fn().mockResolvedValue('mismatch'));
        fireEvent.click(screen.getByRole('button', { name: a.setup_saved }));
        fireEvent.change(screen.getByLabelText(a.setup_retype_label), { target: { value: 'ABCD' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: a.continue })); });
        expect(screen.getByText(a.setup_mismatch)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: a.show_again }));
        expect(screen.getByText(CODE)).toBeTruthy();
    });
});
