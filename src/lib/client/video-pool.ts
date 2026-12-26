/** The videos that stay loaded, paused, after their card has left the screen. */

/** Chrome on Android gives a page 75 players, 40 on a weak phone. */
const MOST = 30;

const loaded = new Map<Element, () => void>();

/** Keeps the video of `card`; `release` is called when others need its place. */
export function keep(card: Element, release: () => void): () => void {
	loaded.set(card, release);
	if (loaded.size > MOST) makeRoom();
	return () => loaded.delete(card);
}

/** Lets go of the farthest one, never of one within a screen of what is seen. */
function makeRoom() {
	let farthest: { card: Element; away: number } | undefined;
	for (const card of loaded.keys()) {
		const { top, bottom } = card.getBoundingClientRect();
		const away = Math.max(top - innerHeight, -bottom);
		if (away > innerHeight && away > (farthest?.away ?? 0)) farthest = { card, away };
	}
	if (!farthest) return;
	const release = loaded.get(farthest.card)!;
	loaded.delete(farthest.card);
	release();
}
