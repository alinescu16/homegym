/**
 * A finger held still on something. The press then does nothing else: no link opens when the finger
 * lifts, and the browser shows no menu of its own. Moving or scrolling gives it up.
 */

export const HOLD_MS = 500;
/** A finger is never quite still. */
const SLACK = 10;

/** For an element with many things to hold: `targetOf` says which one, or null for none. */
export function longPress(
	targetOf: (event: Event) => HTMLElement | null,
	onhold: (target: HTMLElement) => void
) {
	return (root: HTMLElement) => {
		let start: { x: number; y: number } | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let isHeld = false;

		const giveUp = () => {
			clearTimeout(timer);
			start = undefined;
		};
		const hold = (target: HTMLElement) => {
			if (!start) return;
			giveUp();
			isHeld = true;
			onhold(target);
		};
		const ondown = (event: PointerEvent) => {
			giveUp();
			isHeld = false;
			const target = targetOf(event);
			if (!target || event.pointerType === 'mouse' || !event.isPrimary) return;
			start = { x: event.clientX, y: event.clientY };
			timer = setTimeout(() => hold(target), HOLD_MS);
		};
		const onmove = ({ clientX, clientY }: PointerEvent) => {
			if (start && Math.hypot(clientX - start.x, clientY - start.y) > SLACK) giveUp();
		};
		// Android's own long press, which may be a little sooner.
		const onmenu = (event: Event) => {
			const target = targetOf(event);
			if (!target || (!start && !isHeld)) return;
			event.preventDefault();
			hold(target);
		};
		const onclick = (event: MouseEvent) => {
			// By keys it has no press before it.
			if (!isHeld || event.detail === 0) return;
			isHeld = false;
			event.preventDefault();
			event.stopPropagation();
		};

		root.addEventListener('pointerdown', ondown);
		root.addEventListener('pointermove', onmove);
		root.addEventListener('pointerup', giveUp);
		root.addEventListener('pointercancel', giveUp);
		root.addEventListener('contextmenu', onmenu);
		root.addEventListener('click', onclick, { capture: true });
		return () => {
			giveUp();
			root.removeEventListener('pointerdown', ondown);
			root.removeEventListener('pointermove', onmove);
			root.removeEventListener('pointerup', giveUp);
			root.removeEventListener('pointercancel', giveUp);
			root.removeEventListener('contextmenu', onmenu);
			root.removeEventListener('click', onclick, { capture: true });
		};
	};
}
