/** The decisions of what is swiped aside: a row to be removed, a page to be changed. */

/** How much of the width is enough. */
const ENOUGH = 0.4;
/** Pixels per millisecond of a flick, and how far it has to have come. */
const FLICK = 0.5;
const FLICK_WAY = 32;
/** Where Android's own "back" begins, on a row, which is near it. */
const EDGE = 20;

/** Whether letting go here is enough, however slowly. */
export const isFar = (dx: number, width: number, enough = ENOUGH): boolean =>
	Math.abs(dx) >= width * enough;

/** `speed` is positive to the right; thrown back towards its place, it stays. */
export function goesFar(dx: number, width: number, speed: number, enough = ENOUGH): boolean {
	const outwards = speed * Math.sign(dx);
	if (outwards <= -FLICK) return false;
	return isFar(dx, width, enough) || (outwards >= FLICK && Math.abs(dx) >= FLICK_WAY);
}

/** A finger that begins at the edge of the screen goes back in the history, and moves nothing. */
export const isAtEdge = (x: number, screen: number, edge = EDGE): boolean =>
	x < edge || x > screen - edge;
