// Thresholds and decisions shared by the touch gestures (tab swipe, swipe back, swipe to reply).
// Values from the UI redesign spec §10 / plan part 2.

/** Touches starting this close to the left or right screen edge belong to the browser's own gesture. */
export const EDGE_PX = 24;
/** Movement before a gesture picks its axis. */
export const AXIS_LOCK_PX = 10;
/** A tab swipe or swipe back completes past this share of the width... */
export const TAB_SWITCH_RATIO = 0.3;
/** ...or on a flick faster than this in the drag direction. */
export const FLICK_PX_PER_S = 500;
/** Swipe-to-reply threshold on a bubble. */
export const REPLY_SWIPE_PX = 64;

/** 'x' only when clearly horizontal (|dx| > 1.5·|dy|), so vertical scrolling keeps working. */
export function lockAxis(dx: number, dy: number): 'x' | 'y' | null {
    if (Math.hypot(dx, dy) < AXIS_LOCK_PX) return null;
    return Math.abs(dx) > 1.5 * Math.abs(dy) ? 'x' : 'y';
}

export function startsAtEdge(x: number, width: number): boolean {
    return x < EDGE_PX || x > width - EDGE_PX;
}

/** −1: previous tab / back (finger moved right); 1: next tab (moved left); 0: spring back. */
export function tabSwipeResult(dx: number, width: number, velocityX: number): -1 | 0 | 1 {
    const dir = dx < 0 ? 1 : dx > 0 ? -1 : 0;
    if (dir === 0) return 0;
    const far = Math.abs(dx) > TAB_SWITCH_RATIO * width;
    const flick = Math.abs(velocityX) > FLICK_PX_PER_S && Math.sign(velocityX) === Math.sign(dx);
    return far || flick ? dir : 0;
}

/** Follows the finger up to `limit`, then a quarter of the excess. */
export function rubberBand(dx: number, limit: number): number {
    const a = Math.abs(dx);
    const v = a <= limit ? a : limit + (a - limit) * 0.25;
    return Math.sign(dx) * v;
}
