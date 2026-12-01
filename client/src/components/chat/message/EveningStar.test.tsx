// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EveningStar } from './EveningStar';

afterEach(cleanup);

describe('EveningStar', () => {
    // Sparkles below the last bubble enlarged the chat's scroll area; when they were removed the
    // scroll position was clamped and the new message jumped down.
    it('keeps every sparkle within the bubble height', () => {
        const { container } = render(<EveningStar />);
        const sparks = [...container.querySelectorAll<HTMLElement>('.evening-spark')];
        expect(sparks.length).toBeGreaterThan(0);
        for (const s of sparks) {
            expect(s.style.top).toMatch(/%$/);
            expect(parseFloat(s.style.top)).toBeGreaterThanOrEqual(0);
            expect(parseFloat(s.style.top)).toBeLessThanOrEqual(80);
        }
    });
});
