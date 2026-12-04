// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { AccountGate } from './AccountGate';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);

type GateProps = Parameters<typeof AccountGate>[0];

function renderGate(state: GateProps['state']) {
    const onRetry = vi.fn();
    const onLogout = vi.fn();
    const { container } = render(
        <NextIntlClientProvider locale="en" messages={en}>
            <AccountGate state={state} approval={null} approvalFailed={false}
                         onCreateKeys={vi.fn()} onUnlock={vi.fn()} onStartApproval={vi.fn()}
                         onCancelApproval={vi.fn()} onRetry={onRetry} onLogout={onLogout} />
        </NextIntlClientProvider>,
    );
    return { container, onRetry, onLogout };
}

describe('AccountGate', () => {
    it('loading shows the idle owl and says what is happening', () => {
        const { container } = renderGate({ kind: 'loading' });
        expect(container.querySelector('[data-mood="idle"]')).toBeTruthy();
        expect(screen.getByText(en.account.loading)).toBeTruthy();
    });

    it('an error shows the error owl, the message and both ways out', () => {
        const { container, onRetry, onLogout } = renderGate({ kind: 'error', reason: 'device_limit' } as GateProps['state']);
        expect(container.querySelector('[data-mood="error"]')).toBeTruthy();
        expect(screen.getByText(en.account.error_device_limit)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: en.account.retry }));
        fireEvent.click(screen.getByRole('button', { name: en.account.logout }));
        expect(onRetry).toHaveBeenCalled();
        expect(onLogout).toHaveBeenCalled();
    });
});
