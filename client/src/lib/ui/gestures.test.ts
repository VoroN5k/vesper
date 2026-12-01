import { describe, expect, it } from 'vitest';
import {
    AXIS_LOCK_PX, EDGE_PX, FLICK_PX_PER_S, REPLY_SWIPE_PX, TAB_SWITCH_RATIO,
    lockAxis, rubberBand, startsAtEdge, tabSwipeResult,
} from './gestures';

describe('gesture constants', () => {
    it('match the spec', () => {
        expect([EDGE_PX, AXIS_LOCK_PX, TAB_SWITCH_RATIO, FLICK_PX_PER_S, REPLY_SWIPE_PX]).toEqual([24, 10, 0.3, 500, 64]);
    });
});

describe('lockAxis', () => {
    it('waits below 10 px', () => { expect(lockAxis(6, 0)).toBeNull(); });
    it('locks to x when clearly horizontal', () => { expect(lockAxis(12, 4)).toBe('x'); });
    it('locks to y otherwise', () => { expect(lockAxis(12, 10)).toBe('y'); });
    it('works for leftward moves too', () => { expect(lockAxis(-20, 3)).toBe('x'); });
});

describe('startsAtEdge', () => {
    it('within 24 px of either edge', () => {
        expect(startsAtEdge(10, 390)).toBe(true);
        expect(startsAtEdge(380, 390)).toBe(true);
        expect(startsAtEdge(100, 390)).toBe(false);
    });
});

describe('tabSwipeResult', () => {
    it('past 30 % to the left goes to the next tab', () => { expect(tabSwipeResult(-0.31 * 390, 390, 0)).toBe(1); });
    it('a fast flick switches even when short', () => { expect(tabSwipeResult(-50, 390, -600)).toBe(1); });
    it('short and slow stays', () => { expect(tabSwipeResult(-50, 390, -100)).toBe(0); });
    it('to the right goes to the previous tab', () => { expect(tabSwipeResult(130, 390, 0)).toBe(-1); });
    it('a flick against the drag direction does not switch', () => { expect(tabSwipeResult(-50, 390, 700)).toBe(0); });
});

describe('rubberBand', () => {
    it('follows up to the limit, then a quarter of the excess', () => {
        expect(rubberBand(40, 64)).toBe(40);
        expect(rubberBand(100, 64)).toBe(73);
        expect(rubberBand(-100, 64)).toBe(-73);
    });
});
