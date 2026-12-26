import { wayOf } from './pull.js';
import { sideways } from './sideways.js';
import { goesFar, isAtEdge, isFar } from './swipe.js';

/**
 * On the place of a card that a finger may push to the right, out of the list; its first child is
 * the card. To the left it is no drag of the card, and changes the screen as anywhere else.
 */
export const PUSHED = 'data-push';

const SLIDE_MS = 160;

type Options = {
	/** Which one moves, and whether letting go now is enough; null once all are at rest. */
	onswipe: (swiped: { id: string; isReady: boolean } | null) => void;
	onpushed: (id: string) => void;
};

/** Whether the first pixels push a card: then the page stays. */
export const pushesCard = (target: Element | null, dx: number): boolean =>
	dx > 0 && !!target?.closest(`[${PUSHED}]`);

/** One gesture for a whole list, which may have hundreds of cards. */
export function pushCards(list: HTMLElement, { onswipe, onpushed }: Options): () => void {
	let place: HTMLElement | null = null;
	let card: HTMLElement | null = null;
	let width = 1;
	let wasReady: boolean | null = null;
	let slide: Animation | undefined;

	function show(dx: number) {
		const isReady = isFar(dx, width);
		if (isReady === wasReady) return;
		wasReady = isReady;
		onswipe({ id: place!.getAttribute(PUSHED)!, isReady });
	}

	function rest() {
		slide?.cancel();
		slide = undefined;
		card?.style.removeProperty('transform');
		card = null;
		wasReady = null;
		onswipe(null);
	}

	const stop = sideways(list, {
		accepts: ({ pointerType, clientX, target }) => {
			if (pointerType !== 'touch' || slide || isAtEdge(clientX, innerWidth)) return false;
			if ((visualViewport?.scale ?? 1) !== 1) return false;
			place = (target as Element).closest<HTMLElement>(`[${PUSHED}]`);
			return place !== null;
		},
		decide: (dx, dy) => {
			const way = wayOf(dx, dy);
			return way && way !== 'vertical' && dx > 0;
		},
		onmove: (dx) => {
			if (!card) {
				card = place!.firstElementChild as HTMLElement;
				width = place!.offsetWidth;
			}
			const way = Math.max(0, dx);
			show(way);
			card.style.transform = `translateX(${way}px)`;
		},
		onend: (dx, speed) => {
			if (!card) return;
			const way = Math.max(0, dx);
			const isOut = way > 0 && speed !== null && goesFar(way, width, speed);
			const id = place!.getAttribute(PUSHED)!;
			const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
			const at = (x: number) => ({ transform: `translateX(${x}px)` });
			slide = card.animate([at(way), at(isOut ? width : 0)], {
				duration: isCalm ? 0 : SLIDE_MS,
				easing: 'ease-out',
				fill: 'forwards'
			});
			const own = slide;
			own.onfinish = () => {
				if (isOut) onpushed(id);
				rest();
			};
		}
	});
	return () => {
		stop();
		slide?.cancel();
	};
}
