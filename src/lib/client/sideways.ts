import { speedOf, type Move } from './pull.js';

/**
 * Whatever has its own sideways or free drag carries this attribute, so that a finger that begins on
 * it doesn't change the screen too.
 */
export const OWN_DRAG = 'data-own-drag';

type Options = {
	/** Whether a press may become a drag. */
	accepts: (event: PointerEvent) => boolean;
	/** The first pixels are known: null is not yet, false that it is no drag of ours. */
	decide: (dx: number, dy: number) => boolean | null;
	onmove: (dx: number) => void;
	/** `speed` in pixels per millisecond, positive to the right; null when it was taken away. */
	onend: (dx: number, speed: number | null) => void;
	/** Keeps the events of a pointer that leaves; touches keep them anyway. */
	capture?: boolean;
};

/** Follows a pointer that moves across `node`. The press that moved it opens nothing. */
export function sideways(node: HTMLElement, options: Options): () => void {
	const { accepts, decide, onmove, onend, capture = false } = options;
	let start: { id: number; x: number; y: number } | undefined;
	let isHeld = false;
	let moves: Move[] = [];
	let swallow = false;

	const events = new AbortController();
	const { signal } = events;
	node.addEventListener(
		'pointerdown',
		(event) => {
			if (!event.isPrimary || event.button !== 0 || isHeld) return;
			swallow = false;
			start = undefined;
			if (!accepts(event)) return;
			start = { id: event.pointerId, x: event.clientX, y: event.clientY };
			moves = [];
		},
		{ signal }
	);
	node.addEventListener(
		'pointermove',
		(event) => {
			if (event.pointerId !== start?.id) return;
			const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
			if (!isHeld) {
				const isOurs = decide(dx, dy);
				if (isOurs === false) start = undefined;
				if (!isOurs) return;
				isHeld = swallow = true;
				if (capture) node.setPointerCapture(event.pointerId);
			}
			moves.push({ at: event.clientX, time: event.timeStamp });
			onmove(dx);
		},
		{ signal }
	);
	const end = (event: PointerEvent) => {
		if (event.pointerId !== start?.id) return;
		const dx = (moves.at(-1)?.at ?? start.x) - start.x;
		start = undefined;
		if (!isHeld) return;
		isHeld = false;
		onend(dx, event.type === 'pointerup' ? speedOf(moves, event.timeStamp) : null);
	};
	node.addEventListener('pointerup', end, { signal });
	node.addEventListener('pointercancel', end, { signal });
	node.addEventListener(
		'click',
		(event) => {
			if (!swallow || event.detail === 0) return;
			swallow = false;
			event.preventDefault();
			event.stopPropagation();
		},
		{ signal, capture: true }
	);
	return () => events.abort();
}
