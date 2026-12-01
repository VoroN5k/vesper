import { describe, expect, it } from 'vitest';
import { forwardPayload } from './forward';

describe('forwardPayload', () => {
    it('forward drops ttl', () => {
        expect(forwardPayload({ v: 1, t: 'text', body: 'x', ttl: 30 }, 'alice'))
            .toEqual({ v: 1, t: 'text', body: 'x', fwd: { name: 'alice' } });
    });

    it('forward keeps an existing fwd', () => {
        expect(forwardPayload({ v: 1, t: 'gif', id: 'abc', fwd: { name: 'carol' } }, 'bob'))
            .toEqual({ v: 1, t: 'gif', id: 'abc', fwd: { name: 'carol' } });
    });

    it('trims a long sender name to 64 characters', () => {
        const p = forwardPayload({ v: 1, t: 'text', body: 'x' }, 'n'.repeat(80));
        expect(p.fwd?.name).toHaveLength(64);
    });

    it('falls back to a neutral name when the sender name is empty', () => {
        expect(forwardPayload({ v: 1, t: 'text', body: 'x' }, '').fwd).toEqual({ name: '?' });
    });

    it('strips control and bidi characters from the sender name so the payload stays valid', () => {
        expect(forwardPayload({ v: 1, t: 'text', body: 'x' }, 'ev‮il').fwd).toEqual({ name: 'evil' });
    });
});
