import { describe, expect, it } from 'vitest';
import { shouldShowDone } from './accountDone';

describe('shouldShowDone', () => {
    it('only after this mount showed the setup or new-device screens', () => {
        expect(shouldShowDone(false, 'ready')).toBe(false);
        expect(shouldShowDone(true, 'ready')).toBe(true);
        expect(shouldShowDone(true, 'needs-keys')).toBe(false);
        expect(shouldShowDone(true, 'loading')).toBe(false);
    });
});
