// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { SelectionBar } from './SelectionBar';

afterEach(cleanup);

function bar(over: Partial<Parameters<typeof SelectionBar>[0]> = {}) {
    const props = {
        count: 3, atCap: false, canForward: true, canDelete: true, deleteBlockedReason: null,
        onForward: vi.fn(), onDelete: vi.fn(), onCancel: vi.fn(), ...over,
    } as Parameters<typeof SelectionBar>[0];
    render(<NextIntlClientProvider locale="en" messages={en}><SelectionBar {...props} /></NextIntlClientProvider>);
    return props;
}

describe('SelectionBar', () => {
    it('shows the count and runs the actions', () => {
        const p = bar();
        expect(screen.getByText('3 selected')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: en.select.forward }));
        fireEvent.click(screen.getByRole('button', { name: en.select.delete }));
        fireEvent.click(screen.getByRole('button', { name: en.select.cancel }));
        expect(p.onForward).toHaveBeenCalled();
        expect(p.onDelete).toHaveBeenCalled();
        expect(p.onCancel).toHaveBeenCalled();
    });

    it('delete is disabled with the reason when not every message is deletable', () => {
        bar({ canDelete: false, deleteBlockedReason: 'not_yours' });
        const del = screen.getByRole('button', { name: en.select.delete }) as HTMLButtonElement;
        expect(del.disabled).toBe(true);
        expect(del.title).toBe(en.select.not_yours);
    });

    it('forward is disabled when a message cannot be forwarded', () => {
        bar({ canForward: false });
        expect((screen.getByRole('button', { name: en.select.forward }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('a hint shows at the cap', () => {
        bar({ count: 30, atCap: true });
        expect(screen.getByText(en.select.cap)).toBeTruthy();
    });

    it('while a forward or delete runs, both actions are disabled', () => {
        bar({ busy: true });
        expect((screen.getByRole('button', { name: en.select.forward }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: en.select.delete }) as HTMLButtonElement).disabled).toBe(true);
    });
});
