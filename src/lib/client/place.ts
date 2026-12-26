export type Box = { top: number; height: number };

/** The place in a list of a row dragged by `dy`: it passes another once it covers half of it. */
export function placeAt(boxes: Box[], from: number, dy: number): number {
	const { top, height } = boxes[from];
	const middle = (box: Box) => box.top + box.height / 2;
	if (dy > 0) {
		const passed = boxes.slice(from + 1).filter((box) => top + dy + height > middle(box));
		return from + passed.length;
	}
	return from - boxes.slice(0, from).filter((box) => top + dy < middle(box)).length;
}
