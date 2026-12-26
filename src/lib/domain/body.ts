/** How much a muscle worked in a day, for its colour on the body. */
export const INTENSITIES = [
	{ from: 1, label: '1–2', color: '#ffe0a3' },
	{ from: 3, label: '3–5', color: '#ffb02e' },
	{ from: 6, label: '6–9', color: '#ff6b1a' },
	{ from: 10, label: '10+', color: '#e0212b' }
] as const;

export function intensityColor(sets: number): string | undefined {
	return INTENSITIES.findLast(({ from }) => sets >= from)?.color;
}

type Placed<T> = T & { top: number };

/** Moves labels of one side apart, keeping their order and staying within the height. */
export function spread<T extends { y: number }>(
	labels: T[],
	gap: number,
	height: number
): Placed<T>[] {
	const placed = labels.toSorted((a, b) => a.y - b.y).map((label) => ({ ...label, top: label.y }));
	placed.forEach((label, i) => {
		const least = i === 0 ? gap / 2 : placed[i - 1].top + gap;
		label.top = Math.max(label.top, least);
	});
	for (let i = placed.length - 1; i >= 0; i--) {
		const most = i === placed.length - 1 ? height - gap / 2 : placed[i + 1].top - gap;
		placed[i].top = Math.min(placed[i].top, most);
	}
	return placed;
}

/**
 * One label for each muscle, on the side that has fewer so far, from the top down. A muscle
 * that already had a label keeps its side while it is seen there, so nothing jumps.
 */
export function balance<T extends { muscle: string; isLeft: boolean; y: number }>(
	marks: T[],
	before: ReadonlyMap<string, boolean>
): T[] {
	const places = Map.groupBy(
		marks.toSorted((a, b) => a.y - b.y),
		({ muscle }) => muscle
	);
	let left = 0;
	return [...places.values()].map((both) => {
		const wanted = before.get(both[0].muscle) ?? left <= 0;
		const mark = both.find(({ isLeft }) => isLeft === wanted) ?? both[0];
		left += mark.isLeft ? 1 : -1;
		return mark;
	});
}
