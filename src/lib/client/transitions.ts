import type { OnNavigate } from '$app/navigation';
import type { RouteId } from '$app/types';
import { TABS } from '#lib/components/app/tabs.js';

/** `forward` goes deeper, `back` comes out, `fade` is between equals. The tabs lie side by side. */
export type Transition = 'fade' | 'forward' | 'back';

/** How far each page is from the tabs. */
export const DEPTHS: Partial<Record<RouteId, number>> = {
	'/': 0,
	'/exercitii': 0,
	'/progres': 0,
	'/setari': 0,
	'/adauga': 1,
	'/completeaza': 1,
	'/exercitii/[id]': 1,
	'/plan': 1,
	'/setari/claude': 1,
	'/setari/date': 1,
	'/setari/discuri': 1,
	'/setari/echipament': 1,
	'/setari/reguli': 1,
	'/plan/adauga': 2,
	'/plan/favorite': 2,
	'/progres/[exerciseId]': 2,
	'/log/[entryId]': 3
};

type Place = { path: string; route: RouteId | null };

/** Null when the page stays the same, as while its filters change. `delta`: steps in the history. */
export function transitionOf(
	from: Place,
	to: Place,
	{ delta = 0, byTab = false }: { delta?: number; byTab?: boolean } = {}
): Transition | null {
	if (from.path === to.path) return null;
	const [before, after] = [from, to].map(({ route }) => (route ? DEPTHS[route] : undefined));
	const [left, right] = [from, to].map(({ path }) => TABS.findIndex(({ href }) => href === path));
	if (left >= 0 && right >= 0) return right > left ? 'forward' : 'back';
	if (byTab || before === undefined || after === undefined) return 'fade';
	if (before !== after) return after > before ? 'forward' : 'back';
	// The exercises of a plan are beside one another.
	if (after === 0 || (from.route === to.route && to.route !== '/exercitii/[id]')) return 'fade';
	return delta < 0 ? 'back' : 'forward';
}

let current: ViewTransition | undefined;
let ended = Promise.resolve();
/** Kept once the page of the last navigation that moved is there, or was given up. */
let changing: Promise<void> | undefined;
/** The finger came down while something moved. */
let isPressed = false;
let isListening = false;

/**
 * While pages move, Chrome gives every tap to `<html>`, whatever is under the finger. So a press
 * ends the movement, and its click is handed to what is there.
 */
function deliverTaps(): void {
	if (isListening) return;
	isListening = true;
	const onpress = () => {
		isPressed = current !== undefined;
		current?.skipTransition();
	};
	const onclick = (event: MouseEvent) => {
		const isLost = event.isTrusted && event.target === document.documentElement;
		if (!isLost || !(isPressed || current)) return;
		const { clientX, clientY } = event;
		void ended.then(() => {
			const target = document.elementFromPoint(clientX, clientY);
			target?.closest<HTMLElement>('input, textarea')?.focus();
			target?.dispatchEvent(
				new MouseEvent('click', {
					bubbles: true,
					cancelable: true,
					composed: true,
					clientX,
					clientY
				})
			);
		});
	};
	window.addEventListener('pointerdown', onpress, { capture: true });
	window.addEventListener('click', onclick, { capture: true });
}

/** The older page has landed, or was given up; then a newer one may come. */
function inTurn({ complete }: OnNavigate): {
	before: Promise<void> | undefined;
	changed: Promise<void>;
} {
	const before = changing;
	const changed = complete
		.catch(() => {})
		.then(() => {
			if (changing === changed) changing = undefined;
		});
	changing = changed;
	return { before, changed };
}

/** For a page that comes by a movement of its own, kept in `moved`. */
export async function after(navigation: OnNavigate, moved: Promise<unknown>): Promise<void> {
	const { before } = inTurn(navigation);
	await before;
	await moved;
}

/**
 * For `onNavigate`, which is called once the data of the new page is here: a slow load is never
 * waited for. The page changes as soon as the returned promise is kept, one or two frames later.
 */
export function animate(navigation: OnNavigate): Promise<void> | undefined {
	const { from, to, type } = navigation;
	// SvelteKit doesn't look whether a newer navigation came while one waits for its movement: the
	// newer one has to wait too, or the older page would land on top of it.
	const before = changing;
	// The browser's own animation of its back gesture.
	const isAnimated = type === 'popstate' && navigation.event.hasUAVisualTransition;
	if (!from || !to || isAnimated || !('startViewTransition' in document)) return before;
	if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return before;

	const target = type === 'link' ? navigation.event.target : null;
	const kind = transitionOf(
		{ path: from.url.pathname, route: from.route.id },
		{ path: to.url.pathname, route: to.route.id },
		{
			delta: type === 'popstate' ? navigation.delta : 0,
			byTab: target instanceof Element && target.closest('[data-shell="tabs"]') !== null
		}
	);
	if (!kind) {
		if (before) current?.skipTransition();
		return before;
	}

	deliverTaps();
	const root = document.documentElement;
	root.dataset.transition = kind;
	// Given up for another one: that has its own transition.
	const { changed } = inTurn(navigation);
	return new Promise((mayChange) => {
		const transition = document.startViewTransition(async () => {
			await before;
			mayChange();
			await changed;
		});
		current = transition;
		// One that is skipped, for example by the next, says so here.
		transition.ready.catch(() => {});
		ended = transition.finished
			.catch(() => {})
			.then(() => {
				if (current !== transition) return;
				current = undefined;
				delete root.dataset.transition;
			});
	});
}
