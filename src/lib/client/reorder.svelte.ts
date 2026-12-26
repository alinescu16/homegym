import { tick } from 'svelte';
import { createAutoScroll } from '@ui-sdk/core';
import { HOLD_MS } from './long-press.js';
import { placeAt, type Box } from './place.js';

type Lifted = { id: string; from: number; to: number; dy: number; boxes: Box[]; held: boolean };

/** A finger is never quite still. */
const SLACK = 6;
const SETTLE_MS = 150;
/** From the ends of the window, where the page begins to scroll: the tabs cover a part. */
const EDGE = 110;

/**
 * A list put in order by dragging: at once by its `[data-handle]`, or after a long press anywhere
 * on a row. The rows are the `[data-id]` children of the list; the page keeps their order, and
 * `move` gets one change, on the drop.
 */
export class Reorder {
	#move: (id: string, by: number) => void;
	#lifted = $state.raw<Lifted | null>(null);

	constructor(move: (id: string, by: number) => void) {
		this.#move = move;
	}

	/** One is in the air, or on its way down. */
	get isOn(): boolean {
		return this.#lifted !== null;
	}

	isLifted(id: string): boolean {
		return this.#lifted?.id === id;
	}

	/** How far a row is from its own place, for its style. */
	shift(id: string, index: number): string | undefined {
		const lifted = this.#lifted;
		if (!lifted) return undefined;
		const { from, to, boxes, dy } = lifted;
		if (id === lifted.id) return `translateY(${dy}px)`;
		if (index > from && index <= to) return `translateY(${-boxes[from].height}px)`;
		if (index < from && index >= to) return `translateY(${boxes[from].height}px)`;
		return 'translateY(0px)';
	}

	isMoving(id: string): boolean {
		return this.#lifted !== null && (this.#lifted.id !== id || !this.#lifted.held);
	}

	/** On the list. */
	attach = (list: HTMLElement) => {
		/** `at`: where the finger is now, from the top of the window; `scroll`: of the page, when it lifted. */
		let press:
			| { id: number; row: HTMLElement; x: number; y: number; at: number; scroll: number }
			| undefined;
		let hold: ReturnType<typeof setTimeout> | undefined;
		let settling: ReturnType<typeof setTimeout> | undefined;
		let swallow = false;
		const rows = () => [...list.querySelectorAll<HTMLElement>(':scope > [data-id]')];
		const scroll = createAutoScroll({ edge: EDGE, onScroll: () => follow() });

		const lift = () => {
			if (!press) return;
			clearTimeout(hold);
			const all = rows();
			const boxes = all.map((row) => {
				const { top, height } = row.getBoundingClientRect();
				return { top: top + scrollY, height };
			});
			const from = all.indexOf(press.row);
			swallow = true;
			press.scroll = scrollY;
			this.#lifted = { id: press.row.dataset.id!, from, to: from, dy: 0, boxes, held: true };
		};
		const follow = () => {
			const lifted = this.#lifted;
			if (!press || !lifted?.held) return;
			const dy = press.at - press.y + scrollY - press.scroll;
			this.#lifted = { ...lifted, dy, to: placeAt(lifted.boxes, lifted.from, dy) };
		};

		const drop = (isKept: boolean) => {
			clearTimeout(hold);
			scroll.stop();
			press = undefined;
			const lifted = this.#lifted;
			if (!lifted?.held) return;
			const { id, from, boxes } = lifted;
			const to = isKept ? lifted.to : from;
			const passed = to > from ? boxes.slice(from + 1, to + 1) : boxes.slice(to, from);
			const way = passed.reduce((sum, { height }) => sum + height, 0);
			this.#lifted = { ...lifted, to, dy: to > from ? way : -way, held: false };
			const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
			settling = setTimeout(
				() => {
					this.#lifted = null;
					if (to !== from) this.#move(id, to - from);
				},
				isCalm ? 0 : SETTLE_MS
			);
		};

		const ondown = (event: PointerEvent) => {
			swallow = false;
			if (this.#lifted || !event.isPrimary || event.button !== 0) return;
			const target = event.target as Element;
			const row = target.closest<HTMLElement>('[data-id]');
			if (!row) return;
			const { pointerId: id, clientX: x, clientY: y } = event;
			press = { id, row, x, y, at: y, scroll: 0 };
			if (target.closest('[data-handle]')) lift();
			else hold = setTimeout(lift, HOLD_MS);
		};
		const onmove = (event: PointerEvent) => {
			if (event.pointerId !== press?.id) return;
			if (!this.#lifted) {
				const way = Math.hypot(event.clientX - press.x, event.clientY - press.y);
				if (way >= SLACK) drop(false);
				return;
			}
			// Changed meanwhile, also on another device: the places are no longer those.
			if (rows().length !== this.#lifted.boxes.length) return drop(false);
			// Not on the press itself: after that Chrome sends the next click of a mouse to the old row.
			if (!list.hasPointerCapture(press.id)) list.setPointerCapture(press.id);
			press.at = event.clientY;
			follow();
			scroll.update(event.clientX, event.clientY);
		};
		const onend = (event: PointerEvent) => {
			if (event.pointerId === press?.id) drop(event.type === 'pointerup');
		};
		// A finger that lifted a row after a long press would still scroll the page.
		const ontouchmove = (event: TouchEvent) => {
			if (this.#lifted && event.cancelable) event.preventDefault();
		};
		const onmenu = (event: Event) => {
			if (press) event.preventDefault();
		};
		const onclick = (event: MouseEvent) => {
			if (!swallow || event.detail === 0) return;
			swallow = false;
			event.preventDefault();
			event.stopPropagation();
		};
		const onkeydown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || !this.#lifted?.held) return;
			event.stopPropagation();
			drop(false);
		};

		const events = new AbortController();
		const { signal } = events;
		list.addEventListener('pointerdown', ondown, { signal });
		list.addEventListener('pointermove', onmove, { signal });
		list.addEventListener('pointerup', onend, { signal });
		list.addEventListener('pointercancel', onend, { signal });
		list.addEventListener('touchmove', ontouchmove, { signal, passive: false });
		list.addEventListener('contextmenu', onmenu, { signal });
		list.addEventListener('click', onclick, { signal, capture: true });
		window.addEventListener('keydown', onkeydown, { signal, capture: true });
		return () => {
			clearTimeout(hold);
			clearTimeout(settling);
			scroll.stop();
			events.abort();
			this.#lifted = null;
		};
	};

	/** The arrows on a handle; the focus stays on it though its row moves in the page. */
	key = async (event: KeyboardEvent, id: string): Promise<void> => {
		const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
		if (!by || this.#lifted) return;
		event.preventDefault();
		const handle = event.currentTarget as HTMLElement;
		this.#move(id, by);
		await tick();
		handle.focus();
	};
}
