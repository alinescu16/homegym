import { expect, test } from 'vitest';
import { placeAt } from './place.js';

/** Of different heights: 0–60, 60–160, 160–220, 220–280. */
const boxes = [60, 100, 60, 60].map((height, index, all) => ({
	top: all.slice(0, index).reduce((sum, one) => sum + one, 0),
	height
}));

test.each([
	['still', 1, 0, 1],
	['a little down', 0, 49, 0],
	['past half of the next one', 0, 51, 1],
	['past two', 0, 131, 2],
	['far below the last', 0, 5000, 3],
	['a little up', 2, -49, 2],
	['past half of the one before', 2, -51, 1],
	['far above the first', 3, -5000, 0]
])('%s', (_, from, dy, to) => {
	expect(placeAt(boxes, from, dy)).toBe(to);
});
