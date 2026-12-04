import { describe, expect, it } from 'vitest';
import { formatRecoveryInput } from './recoveryCodeInput';

describe('formatRecoveryInput', () => {
    it('uppercases and groups by four', () => {
        expect(formatRecoveryInput('abcd efgh')).toEqual({ display: 'ABCD-EFGH', invalid: false });
    });

    it('folds look-alike letters, Cyrillic included', () => {
        expect(formatRecoveryInput('o1l-iАВ').display).toBe('0111-AB');
        expect(formatRecoveryInput('кмнорстх').display).toBe('KMH0-PCTX');
    });

    it('stops at 28 symbols', () => {
        const display = formatRecoveryInput('A'.repeat(40)).display;
        expect(display.replaceAll('-', '')).toHaveLength(28);
        expect(display.split('-')).toHaveLength(7);
    });

    it('drops and reports a character that is not in the code', () => {
        expect(formatRecoveryInput('AB!C')).toEqual({ display: 'ABC', invalid: true });
        expect(formatRecoveryInput('ABU').invalid).toBe(true);
    });

    it('ignores separators, with no trailing dash', () => {
        expect(formatRecoveryInput('ABCD-')).toEqual({ display: 'ABCD', invalid: false });
        expect(formatRecoveryInput(' AB–CD ').display).toBe('ABCD');
    });
});
