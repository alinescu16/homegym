import { describe, expect, test } from 'vitest';
import { nextRows } from './video-ahead.js';

/** Six rows of two cards, 200 px high, 20 px between them; `scrolled` from the top. */
const grid = (scrolled: number) =>
	Array.from({ length: 12 }, (_, i) => {
		const top = Math.floor(i / 2) * 220 - scrolled;
		return { top, bottom: top + 200 };
	});

describe('the next rows', () => {
	test('down: the first two of which less than half is seen', () => {
		expect(nextRows(grid(0), 600, true)).toEqual([6, 7, 8, 9]);
		// The third row, 440 to 640, is cut in its lower half.
		expect(nextRows(grid(0), 500, true)).toEqual([4, 5, 6, 7]);
	});

	test('up: the nearest first', () => {
		expect(nextRows(grid(700), 600, false)).toEqual([4, 5, 2, 3]);
	});

	test('nothing past the ends', () => {
		expect(nextRows(grid(0), 600, false)).toEqual([]);
		expect(nextRows(grid(900), 600, true)).toEqual([]);
		expect(nextRows([], 600, true)).toEqual([]);
	});

	test('cards of one row need not start at the same fraction of a pixel', () => {
		const places = [700.2, 700.4, 920, 1140].map((top) => ({ top, bottom: top + 200 }));
		expect(nextRows(places, 600, true)).toEqual([0, 1, 2]);
	});
});
