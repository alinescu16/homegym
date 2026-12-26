import { describe, expect, test } from 'vitest';
import { endsOpen, speedOf, wayOf } from './pull.js';

test.each([
	['closed, a little', false, 0.2, 0, false],
	['closed, a third', false, 0.34, 0, true],
	['closed, a quick flick down', false, 0.1, 0.6, true],
	['closed, far, but thrown back', false, 0.8, -0.6, false],
	['open, a little', true, 0.8, 0, true],
	['open, a third', true, 0.66, 0, false],
	['open, a quick flick up', true, 0.9, -0.6, false],
	['open, far, but thrown back', true, 0.2, 0.6, true]
])('%s', (_, wasOpen, progress, speed, open) => {
	expect(endsOpen(wasOpen, progress, speed)).toBe(open);
});

describe('the speed', () => {
	const moves = [0, 50, 100, 150, 200].map((time) => ({ time, at: time < 100 ? 0 : time - 100 }));
	test('is that of the last moments', () => expect(speedOf(moves, 210)).toBe(1));
	test('is none after a rest', () => expect(speedOf(moves, 300)).toBe(0));
	test('is none without a move', () => {
		expect(speedOf([], 10)).toBe(0);
		expect(speedOf([{ at: 5, time: 10 }], 10)).toBe(0);
	});
});

test('a finger that goes across, or barely moves, pulls nothing', () => {
	expect(wayOf(3, 5)).toBeNull();
	expect(wayOf(2, -8)).toBe('vertical');
	expect(wayOf(9, 8)).toBe('other');
});
