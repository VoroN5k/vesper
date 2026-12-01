// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

afterEach(cleanup);

function open() {
    const h = { onConfirm: vi.fn(), onCancel: vi.fn() };
    render(<ConfirmDialog title="Delete?" body="For everyone." confirmLabel="Delete" cancelLabel="Cancel" danger {...h} />);
    return h;
}

describe('ConfirmDialog', () => {
    it('is a labelled dialog', () => {
        open();
        expect(screen.getByRole('alertdialog', { name: 'Delete?' })).toBeTruthy();
    });

    it('confirm and cancel call back', () => {
        const h = open();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(h.onConfirm).toHaveBeenCalledTimes(1);
        expect(h.onCancel).toHaveBeenCalledTimes(1);
    });

    it('Escape cancels', () => {
        const h = open();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(h.onCancel).toHaveBeenCalled();
    });
});
