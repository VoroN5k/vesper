// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DigitCells } from './DigitCells';

afterEach(cleanup);

function Harness({ onComplete }: { onComplete: (code: string) => void }) {
    const [value, setValue] = useState('');
    return (
        <>
            <DigitCells value={value} onChange={setValue} onComplete={onComplete} ariaLabel="Code" />
            <output data-testid="value">{value}</output>
        </>
    );
}

const cells = () => screen.getAllByRole('textbox');

describe('DigitCells', () => {
    it('submits once when the sixth digit is typed', () => {
        const onComplete = vi.fn();
        render(<Harness onComplete={onComplete} />);
        '123456'.split('').forEach((d, i) => fireEvent.change(cells()[i], { target: { value: d } }));
        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(onComplete).toHaveBeenCalledWith('123456');
    });

    it('ignores a letter', () => {
        render(<Harness onComplete={vi.fn()} />);
        fireEvent.change(cells()[0], { target: { value: 'a' } });
        expect(screen.getByTestId('value').textContent).toBe('');
    });

    it('fills and submits a pasted code with a space', () => {
        const onComplete = vi.fn();
        render(<Harness onComplete={onComplete} />);
        fireEvent.paste(cells()[0], { clipboardData: { getData: () => '123 456' } });
        expect(onComplete).toHaveBeenCalledWith('123456');
    });

    it('backspace in an empty cell clears the previous one and moves there', () => {
        render(<Harness onComplete={vi.fn()} />);
        fireEvent.change(cells()[0], { target: { value: '1' } });
        fireEvent.change(cells()[1], { target: { value: '2' } });
        fireEvent.keyDown(cells()[2], { key: 'Backspace' });
        expect(screen.getByTestId('value').textContent).toBe('1');
        expect(document.activeElement).toBe(cells()[1]);
    });
});
