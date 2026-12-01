import { describe, expect, it } from 'vitest';
import { callRecordFor } from './callRecord';

const T0 = 1_000_000;

describe('callRecordFor (what the caller writes into the chat when a call ends)', () => {
    it('a connected call that ends is answered, with its length in whole seconds', () => {
        expect(callRecordFor('ended', 'audio', T0, T0 + 73_400)).toEqual({ v: 1, t: 'call', kind: 'audio', outcome: 'answered', dur: 73 });
    });

    it('a call that never connected is missed, whatever ended it', () => {
        expect(callRecordFor('ended', 'video', null, T0)).toEqual({ v: 1, t: 'call', kind: 'video', outcome: 'missed' });
        expect(callRecordFor('cancelled', 'audio', null, T0).outcome).toBe('missed');
        expect(callRecordFor('no-answer', 'audio', null, T0).outcome).toBe('missed');
    });

    it('declined and busy', () => {
        expect(callRecordFor('rejected', 'audio', null, T0).outcome).toBe('declined');
        expect(callRecordFor('busy', 'audio', null, T0).outcome).toBe('busy');
    });

    it('caps the length at a day (the payload limit)', () => {
        expect(callRecordFor('ended', 'audio', T0, T0 + 3 * 86_400_000).dur).toBe(86_400);
    });
});
