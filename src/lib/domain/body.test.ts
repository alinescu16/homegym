import { expect, test } from 'vitest';
import { balance, INTENSITIES, intensityColor, spread } from './body.js';

test('a colour for each intensity', () => {
	const [light, some, much, most] = INTENSITIES.map(({ color }) => color);
	expect([0, 1, 2, 3, 5, 6, 9, 10, 30].map(intensityColor)).toEqual([
		undefined, light, light, some, some, much, much, most, most
	]); // prettier-ignore
});

test('labels keep their order and their distance, inside the height', () => {
	const tops = (ys: number[]) => spread(ys.map((y) => ({ y })), 30, 200).map(({ top }) => top); // prettier-ignore
	expect(tops([])).toEqual([]);
	expect(tops([100])).toEqual([100]);
	expect(tops([100, 90, 95])).toEqual([90, 120, 150]);
	expect(tops([0, 5])).toEqual([15, 45]);
	expect(tops([180, 198, 199])).toEqual([125, 155, 185]);
});

test('labels share the two sides, and stay where they were', () => {
	const at = (muscle: string, y: number, ...sides: ('left' | 'right')[]) =>
		sides.map((side) => ({ muscle, y, isLeft: side === 'left' }));
	const marks = [
		...at('quads', 300, 'left', 'right'),
		...at('chest', 100, 'left', 'right'),
		...at('biceps', 150, 'left', 'right'),
		...at('back', 90, 'left')
	];
	const sides = (before: [string, boolean][] = []) =>
		balance(marks, new Map(before)).map(({ muscle, isLeft }) => `${muscle} ${isLeft}`);
	expect(sides()).toEqual(['back true', 'chest false', 'biceps true', 'quads false']);
	expect(sides([['quads', true], ['back', false]])).toEqual([
		'back true', 'chest false', 'biceps true', 'quads true'
	]); // prettier-ignore
});
