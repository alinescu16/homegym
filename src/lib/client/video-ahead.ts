/**
 * Fetches the small videos of the next rows of a list before they are seen, into the browser's own
 * cache, where the `<video>` finds them.
 */

const ROWS = 2;
const AT_ONCE = 4;
/** Faster than this the rows only pass by. In pixels per millisecond. */
const FAST = 1.5;
const LOOK_MS = 120;

type Place = { top: number; bottom: number };
type Connection = { saveData?: boolean; effectiveType?: string };

/** Which of `places` are in the next rows that way, the nearest first; less than half is seen of them. */
export function nextRows(places: Place[], height: number, down: boolean, rows = ROWS): number[] {
	const ahead = places
		.map(({ top, bottom }, index) => ({ index, top, middle: (top + bottom) / 2 }))
		.filter(({ middle }) => (down ? middle > height : middle < 0))
		.sort((a, b) => (down ? a.top - b.top : b.top - a.top));
	const tops = [...new Set(ahead.map(({ top }) => Math.round(top)))].slice(0, rows);
	return ahead.filter(({ top }) => tops.includes(Math.round(top))).map(({ index }) => index);
}

const cards = new Map<Element, string>();
const active = new Map<string, AbortController>();
const fetched = new Set<string>();
let down = true;
let last = { y: 0, time: 0 };
let speed = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Whether the browser should have it already. */
export const isFetched = (video: string) => fetched.has(video);

/** Follows a card with a video while it is on the page. */
export function follow(card: Element, video: string): () => void {
	if (cards.size === 0) {
		last = { y: scrollY, time: performance.now() };
		down = true;
		speed = 0;
		window.addEventListener('scroll', onscroll, { passive: true });
	}
	cards.set(card, video);
	lookSoon();
	return () => {
		cards.delete(card);
		if (cards.size > 0) return lookSoon();
		window.removeEventListener('scroll', onscroll);
		clearTimeout(timer);
		timer = undefined;
		for (const one of active.values()) one.abort();
	};
}

function onscroll() {
	const now = { y: scrollY, time: performance.now() };
	const by = now.y - last.y;
	if (by === 0) return;
	speed = Math.abs(by) / Math.max(1, now.time - last.time);
	down = by > 0;
	last = now;
	lookSoon();
}

function lookSoon() {
	timer ??= setTimeout(look, LOOK_MS);
}

function look() {
	timer = undefined;
	const followed = [...cards];
	const places = followed.map(([card]) => card.getBoundingClientRect());
	const wanted = nextRows(places, innerHeight, down).map((index) => followed[index][1]);

	// One that came on the screen meanwhile goes on: its card waits for it.
	const seen = followed.filter((_, i) => places[i].bottom > 0 && places[i].top < innerHeight);
	const kept = new Set([...wanted, ...seen.map(([, video]) => video)]);
	for (const [video, one] of active) if (!kept.has(video)) one.abort();

	if (isFrugal()) return;
	if (speed > FAST && performance.now() - last.time < LOOK_MS) return lookSoon();
	for (const video of wanted) {
		if (active.size >= AT_ONCE) return;
		if (!active.has(video) && !fetched.has(video)) void fetchOne(video);
	}
}

function isFrugal(): boolean {
	const { connection } = navigator as { connection?: Connection };
	return Boolean(connection?.saveData) || /2g$/.test(connection?.effectiveType ?? '');
}

async function fetchOne(video: string) {
	const one = new AbortController();
	active.set(video, one);
	let done = false;
	try {
		const response = await fetch(video, { signal: one.signal, priority: 'low' });
		// Only a whole file stays in the cache.
		await response.arrayBuffer();
		done = response.ok;
	} catch {
		// Given up, or the laptop is away: the card asks for it when it is seen.
	}
	if (done) fetched.add(video);
	active.delete(video);
	// After a failure the next scroll tries again.
	if (done && cards.size) lookSoon();
}
