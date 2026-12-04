// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { TwoFactorVerifyModal } from './TwoFactorVerifyModal';

afterEach(cleanup);

function open(onVerify: (code: string) => Promise<boolean>) {
    const onCancel = vi.fn();
    render(<NextIntlClientProvider locale="en" messages={en}>
        <TwoFactorVerifyModal onVerify={onVerify} onCancel={onCancel} />
    </NextIntlClientProvider>);
    return { onCancel };
}

const cells = () => screen.getAllByRole('textbox');
async function typeCode(code: string) {
    for (const [i, d] of code.split('').entries()) {
        await act(async () => { fireEvent.change(cells()[i], { target: { value: d } }); });
    }
}

describe('TwoFactorVerifyModal', () => {
    it('sends the code once the sixth digit is typed', async () => {
        const onVerify = vi.fn().mockResolvedValue(true);
        open(onVerify);
        await typeCode('123456');
        expect(onVerify).toHaveBeenCalledTimes(1);
        expect(onVerify).toHaveBeenCalledWith('123456');
    });

    it('a wrong code shows the error, clears the cells and allows another try', async () => {
        const onVerify = vi.fn().mockResolvedValue(false);
        open(onVerify);
        await typeCode('123456');
        expect(await screen.findByText(en.auth.two_factor.invalid)).toBeTruthy();
        expect(cells().every(c => (c as HTMLInputElement).value === '')).toBe(true);
        await typeCode('654321');
        expect(onVerify).toHaveBeenLastCalledWith('654321');
        expect(onVerify).toHaveBeenCalledTimes(2);
    });

    it('the close button cancels', () => {
        const { onCancel } = open(vi.fn());
        fireEvent.click(screen.getByRole('button', { name: en.auth.two_factor.close }));
        expect(onCancel).toHaveBeenCalled();
    });

    it('no longer mentions the old name', () => {
        open(vi.fn());
        expect(document.body.textContent).not.toContain('Messenger');
    });
});
