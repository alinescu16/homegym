import type { OnNavigate } from '$app/navigation';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { pushesCard } from './card-swipe.js';
import { TABS } from '#lib/components/app/tabs.js';
import { OWN_DRAG, sideways } from './sideways.js';
import { goesFar, isAtEdge } from './swipe.js';
import { tabHref } from './tab-memory.svelte.js';
import { after } from './transitions.js';

/** What belongs to Android's "back". */
const EDGE = 24;
const ENOUGH = 0.3;
/** At the first and the last screen the page only gives a little. */
const GIVES = 0.2;
const GIVES_MOST = 40;
/** The rest of the way takes this long, at the speed of the finger in between. */
const SHORTEST_MS = 110;
const LONGEST_MS = 240;

const PROTECTED = `[${OWN_DRAG}], input, textarea, select, [contenteditable]`;

/** What moves: the page, and the screens beside it, each at its own place at rest. */
let moving: { element: HTMLElement; rest: string }[] = [];
let slides: Animation[] = [];
let phase: 'still' | 'held' | 'sliding' = 'still';
/** Kept once the next screen is in its place; null while none comes by a finger. */
let arrived: Promise<unknown> | null = null;

/** Nothing else may change what is on the screens meanwhile. */
export const isSwiping = (): boolean => phase !== 'still';

/** Much longer than any slide. */
const GUARD_MS = 1000;
let guard: ReturnType<typeof setTimeout> | undefined;

let waiting: (() => void)[] = [];
/** For what takes so long that a finger would feel it: kept once none moves the screens. */
export const whenStill = (): Promise<void> =>
	isSwiping() ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve();

const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const at = (rest: string, dx: number) => `translateX(calc(${rest} + ${dx}px))`;

function hold(holder: HTMLElement) {
	stopMoving();
	phase = 'held';
	moving = (
		[
			// Its fixed buttons stay: under a moved parent they would lose their place.
			['[data-screen]:not([inert]) > [data-screen-content] > :not([data-shell])', '0px'],
			['[data-side="before"]', '-100%'],
			['[data-side="after"]', '100%']
		] as const
	).flatMap(([selector, rest]) =>
		[...holder.querySelectorAll<HTMLElement>(selector)].map((element) => ({ element, rest }))
	);
}

/** Before the first move: a layer of its own. */
function lift() {
	for (const { element } of moving) element.style.willChange = 'transform';
}

/** Only what moves is touched, never the page around it: that would be styled anew each time. */
function place(dx: number) {
	for (const { element, rest } of moving) element.style.transform = at(rest, dx);
}

/** Goes on from where the finger left it. */
function slide(from: number, to: number, speed = 0): Promise<unknown> {
	phase = 'sliding';
	const way = Math.abs(to - from);
	const duration = Math.min(LONGEST_MS, Math.max(SHORTEST_MS, (2 * way) / Math.abs(speed)));
	slides = moving.map(({ element, rest }) =>
		element.animate([{ transform: at(rest, from) }, { transform: at(rest, to) }], {
			duration,
			easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)',
			fill: 'forwards'
		})
	);
	clearTimeout(guard);
	guard = setTimeout(settle, GUARD_MS);
	return Promise.all(slides.map(({ finished }) => finished)).catch(() => {});
}

/** Whatever went wrong, no screen stays moved. */
function settle() {
	hurry();
	guard = setTimeout(clear, GUARD_MS);
}

function clear() {
	clearTimeout(guard);
	stopMoving();
	const kept = waiting;
	waiting = [];
	for (const resolve of kept) resolve();
}

function stopMoving() {
	for (const one of slides) one.cancel();
	for (const { element } of moving) {
		element.style.removeProperty('transform');
		element.style.removeProperty('will-change');
	}
	slides = [];
	moving = [];
	arrived = null;
	phase = 'still';
}

function goBack(from: number) {
	const own = slide(from, 0);
	void own.then(() => {
		if (phase === 'sliding' && !arrived) clear();
	});
}

/** The screen on the side that the finger uncovers. */
const nextTo = (dx: number) => {
	const index = TABS.findIndex(({ href }) => href === page.url.pathname);
	return TABS[index - Math.sign(dx)]?.href;
};

/** On what holds the page: a finger that moves it sideways changes between the screens of the tabs. */
export function swipePages(holder: HTMLElement): () => void {
	const givenOf = (dx: number) =>
		nextTo(dx) ? dx : Math.sign(dx) * Math.min(GIVES_MOST, Math.abs(dx) * GIVES);
	let calm = false;
	let from: Element | null = null;
	const stop = sideways(holder, {
		accepts: ({ pointerType, clientX, target }) => {
			// Asked once: the answer needs the styles, which each move makes old.
			// The next one doesn't wait for the end of the last.
			hurry();
			calm = isCalm();
			from = target as Element;
			return (
				pointerType === 'touch' &&
				// Of an enlarged page the finger looks at another part.
				(visualViewport?.scale ?? 1) === 1 &&
				!isAtEdge(clientX, innerWidth, EDGE) &&
				TABS.some(({ href }) => href === page.url.pathname) &&
				!(target as Element).closest(PROTECTED) &&
				!document.querySelector('[role="dialog"], [role="alertdialog"]')
			);
		},
		decide: (dx, dy) => {
			if (phase !== 'still' || Math.max(Math.abs(dx), Math.abs(dy)) < 8) return null;
			if (pushesCard(from, dx)) return false;
			// When in doubt it scrolls.
			return Math.abs(dx) > 1.5 * Math.abs(dy);
		},
		// Chrome gives one move a frame.
		onmove: (dx) => {
			if (phase !== 'held') {
				if (calm) return;
				hold(holder);
				lift();
			}
			place(givenOf(dx));
		},
		onend: (dx, speed) => {
			const href = nextTo(dx);
			const width = holder.offsetWidth;
			const goes = href && speed !== null && goesFar(dx, width, speed, ENOUGH);
			if (!goes) return phase === 'held' ? goBack(givenOf(dx)) : undefined;
			const isReady = moving.some(({ rest }) => rest === (dx < 0 ? '100%' : '-100%'));
			if (phase !== 'held') return void goto(tabHref(href));
			// One that isn't there yet comes as by a tap.
			if (!isReady) goBack(dx);
			else {
				const edge = holder.querySelector('[data-side]')!.clientWidth;
				arrived = slide(dx, Math.sign(dx) * edge, speed);
			}
			const own = arrived;
			void goto(tabHref(href))
				.catch(() => {})
				.finally(() => {
					// Given up for another page, which found this one in its place.
					if (own && arrived === own) clear();
				});
		}
	});
	// Animations stand still in the background, and the finger's end may never be told.
	const onhidden = () => {
		if (document.hidden && phase !== 'still') settle();
	};
	document.addEventListener('visibilitychange', onhidden);
	return () => {
		document.removeEventListener('visibilitychange', onhidden);
		stop();
		clear();
	};
}

/** Puts every screen at its place at once; a page on its way comes in the same go. */
const hurry = () => {
	for (const one of slides) one.finish();
};

/**
 * For `onNavigate`: the page changes once the screen that a finger brought is in its place, and
 * then nothing is seen to change. Null for every other navigation.
 */
export function bySwipe(navigation: OnNavigate): Promise<void> | null {
	const own = navigation.type === 'goto' ? arrived : null;
	void navigation.complete.catch(() => {}).then(clear);
	// What is pressed right after a swipe doesn't wait for its end.
	if (own) return after(navigation, own);
	hurry();
	return null;
}
