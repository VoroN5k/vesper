import { describe, expect, it } from 'vitest';
import { isPastDeadline } from './cryptoDb';

describe('payload cache expiry', () => {
    it('isPastDeadline only for a numeric deadline at or before now', () => {
        expect(isPastDeadline({ deadline: 1000 }, 1000)).toBe(true);
        expect(isPastDeadline({ deadline: 1001 }, 1000)).toBe(false);
        expect(isPastDeadline({ deadline: '5' }, 1000)).toBe(false);
        expect(isPastDeadline(null, 1000)).toBe(false);
    });
});
