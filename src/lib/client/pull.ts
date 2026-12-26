/** The decisions of a sheet that is pulled open and pushed closed by the finger. */

/** Pixels per millisecond from which the way of the finger counts, not how far it came. */
const FLICK = 0.4;
/** How much of the way is enough. */
const ENOUGH = 1 / 3;
const RECENT_MS = 100;
/** A finger that stood still this long before it left doesn't throw. */
const STILL_MS = 60;

/** Where the finger was, along the one way that counts. */
export type Move = { at: number; time: number };

/** Whether it ends open. `progress` is 0 closed, 1 open; `speed` is positive downwards. */
export function endsOpen(wasOpen: boolean, progress: number, speed: number): boolean {
	if (Math.abs(speed) >= FLICK) return speed > 0;
	return wasOpen ? progress > 1 - ENOUGH : progress >= ENOUGH;
}

/** Of the last moments before the finger left, in pixels per millisecond. */
export function speedOf(moves: Move[], leftAt: number): number {
	const last = moves.at(-1);
	if (!last || leftAt - last.time > STILL_MS) return 0;
	const first = moves.find(({ time }) => last.time - time <= RECENT_MS)!;
	return last.time === first.time ? 0 : (last.at - first.at) / (last.time - first.time);
}

/** Up or down, across, or not known yet. */
export function wayOf(dx: number, dy: number): 'vertical' | 'other' | null {
	if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return null;
	return Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'other';
}
