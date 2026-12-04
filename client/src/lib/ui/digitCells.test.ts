import { describe, expect, it } from 'vitest';
import { digitsFromPaste } from './digitCells';

describe('digitsFromPaste', () => {
    it('keeps the digits of a code pasted with a space', () => {
        expect(digitsFromPaste('123 456', 6)).toBe('123456');
    });

    it('keeps the digits of a code pasted with a dash', () => {
        expect(digitsFromPaste('123-456', 6)).toBe('123456');
    });

    it('rejects too few digits', () => {
        expect(digitsFromPaste('12345', 6)).toBeNull();
    });

    it('rejects too many digits', () => {
        expect(digitsFromPaste('1234567', 6)).toBeNull();
    });

    it('rejects text without digits', () => {
        expect(digitsFromPaste('abcdef', 6)).toBeNull();
    });
});
