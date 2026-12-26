import { expect, test } from 'vitest';
import { goesFar, isAtEdge } from './swipe.js';

test.each([
	['a little', -60, 0, false],
	['two fifths, to the left', -120, 0, true],
	['two fifths, to the right', 120, 0, true],
	['a quick flick', -40, -0.8, true],
	['a flick that barely moved', 20, 0.9, false],
	['far, but thrown back', -200, 0.8, false],
	['a little, thrown back', 60, -0.8, false],
	['far, and slowly back', 150, -0.2, true]
])('%s', (_, dx, speed, removed) => {
	expect(goesFar(dx, 300, speed)).toBe(removed);
});

test('the edges belong to the phone', () => {
	expect([5, 40, 180, 350].map((x) => isAtEdge(x, 360))).toEqual([true, false, false, true]);
});
