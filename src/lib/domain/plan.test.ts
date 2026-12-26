import { describe, expect, test } from 'vitest';
import type { EntryWithSets } from './log.js';
import { entry, running, set, T, unclocked } from './log-fixtures.js';
import {
	copyItems,
	isBegun,
	itemProgress,
	itemToContinue,
	moveItem,
	newItem,
	newPlan,
	nextItem,
	targetOptions,
	type PlanItem
} from './plan.js';

const item = (id: string, fields: Partial<PlanItem> = {}): PlanItem => ({
	id,
	exerciseId: `of-${id}`,
	sets: 3,
	targetLow: 8,
	targetHigh: 10,
	weightG: null,
	...fields
});
const [a, b, c] = ['a', 'b', 'c'].map((id) => item(id));

test('a new plan and a new item', () => {
	expect(newPlan('2026-12-25')).toEqual({ day: '2026-12-25', name: null, minutes: 60, items: [] });
	const exercise = { id: 'bench', sets: 3, targetLow: 5, targetHigh: 8 };
	expect(newItem('a', exercise, 40_000)).toEqual({
		id: 'a',
		exerciseId: 'bench',
		sets: 3,
		targetLow: 5,
		targetHigh: 8,
		weightG: 40_000
	});
});

test('an item moves by one place, never past the ends', () => {
	expect(moveItem([a, b, c], 'b', -1)).toEqual([b, a, c]);
	expect(moveItem([a, b, c], 'b', 1)).toEqual([a, c, b]);
	expect(moveItem([a, b, c], 'a', -1)).toEqual([a, b, c]);
	expect(moveItem([a, b, c], 'c', 1)).toEqual([a, b, c]);
	expect(moveItem([a, b, c], 'gone', 1)).toEqual([a, b, c]);
	expect(moveItem([a, b, c], 'a', 2)).toEqual([b, c, a]);
	expect(moveItem([a, b, c], 'c', -9)).toEqual([c, a, b]);
});

describe('how far an item is', () => {
	const two = [set({ id: '1' }), unclocked({ id: '2' })];
	const doing = (id: string, fields: Partial<EntryWithSets> = {}) =>
		entry({ exerciseId: `of-${id}`, ...fields });

	test('from the sets of its exercise, wherever they were started', () => {
		expect(itemProgress(a, [])).toEqual({ logged: 0, done: false });
		const open = doing('a', { sets: [...two, running({ id: '3' })] });
		expect(itemProgress(a, [open])).toEqual({ logged: 2, done: false });
		expect(itemProgress(b, [open])).toEqual({ logged: 0, done: false });
		// Another exercise stood in its place before.
		expect(itemProgress(a, [doing('b', { planItemId: 'a', sets: two })])).toEqual({
			logged: 0,
			done: false
		});
	});

	test('done once its sets are reached, over all entries', () => {
		const ended = doing('a', { id: 'A', finishedAt: T + 1, sets: [two[0]] });
		expect(itemProgress(a, [ended])).toEqual({ logged: 1, done: false });
		expect(itemProgress(a, [ended, doing('a', { id: 'B', sets: two })])).toEqual({
			logged: 3,
			done: true
		});
	});

	test('or once the user said so, with at least a set', () => {
		const closed = { finishedAt: T + 1, closedByHand: true };
		const first = doing('a', { id: 'A', ...closed, sets: [two[0]] });
		expect(itemProgress(a, [first])).toEqual({ logged: 1, done: true });
		// Another go after that doesn't undo it.
		const later = doing('a', { id: 'B', sets: [two[1]] });
		expect(itemProgress(a, [first, later])).toEqual({ logged: 2, done: true });
		expect(itemProgress(a, [doing('a', closed)])).toEqual({ logged: 0, done: false });
	});

	test('the next one is the first half done or untouched', () => {
		const done = doing('a', { finishedAt: T + 1, closedByHand: true, sets: two });
		const half = doing('b', { id: 'B', finishedAt: T + 1, sets: two });
		expect(nextItem([a, b, c], [])).toBe(a);
		expect(nextItem([a, b, c], [done])).toBe(b);
		expect(nextItem([a, b, c], [done, half])).toBe(b);
		expect(nextItem([a, b, c], [done], 'b')).toBe(c);
		expect(nextItem([a, b], [done], 'b')).toBeNull();
		expect(nextItem([], [])).toBeNull();
	});

	test('to go on: the one under way, then the next one', () => {
		const underWay = doing('c', { sets: [running()] });
		expect(itemToContinue([a, b, c], [underWay])).toBe(c);
		expect(itemToContinue([a, b], [underWay])).toBe(a);
		expect(itemToContinue([a, b, c], [doing('c', { finishedAt: T + 1, sets: two })])).toBe(a);
		// With its sets reached it is done, though its entry still goes on.
		const reached = doing('b', { sets: [...two, set({ id: '3' })] });
		expect(itemProgress(b, [reached]).logged).toBe(b.sets);
		expect(itemToContinue([a, b, c], [reached])).toBe(a);
		expect(itemToContinue([b], [reached])).toBeNull();
		expect(itemToContinue([], [])).toBeNull();
	});

	test('begun with the first set, also while it runs', () => {
		expect(isBegun([a, b], [])).toBe(false);
		expect(isBegun([a, b], [doing('c', { sets: two })])).toBe(false);
		expect(isBegun([a, b], [doing('b', { sets: [running()] })])).toBe(true);
		expect(isBegun([a, b], [doing('b', { finishedAt: T + 1, sets: two })])).toBe(true);
	});
});

test('a copy has its own ids and the weights of now', () => {
	const stored = [item('a', { weightG: 40_000 }), item('b', { weightG: 20_000 }), c];
	let count = 0;
	const copy = copyItems(stored, () => `new-${++count}`, { 'of-a': 45_000 });
	expect(copy).toEqual([
		{ ...stored[0], id: 'new-1', weightG: 45_000 },
		{ ...stored[1], id: 'new-2' },
		{ ...stored[2], id: 'new-3' }
	]);
	expect(stored[0]).toMatchObject({ id: 'a', weightG: 40_000 });
});

describe('the choices of a target', () => {
	const ends = (logType: Parameters<typeof targetOptions>[0]) => {
		const options = targetOptions(logType, []);
		return [options.length, options[0], options.at(-1)];
	};

	test('by type', () => {
		const reps = [40, { value: '1', label: '1' }, { value: '40', label: '40' }];
		expect(ends('reps')).toEqual(reps);
		expect(ends('weight_reps')).toEqual(reps);
		const seconds = [120, { value: '5', label: '0:05' }, { value: '600', label: '10:00' }];
		expect(ends('time')).toEqual(seconds);
		expect(ends('weight_time')).toEqual(seconds);
		expect(ends('walk')).toEqual([
			240,
			{ value: '60', label: '1 min' },
			{ value: '14400', label: '240 min' }
		]);
	});

	test('what is stored stays among them', () => {
		const labels = targetOptions('time', [43, 45, 700]).map(({ label }) => label);
		expect(labels).toHaveLength(122);
		expect(labels.slice(7, 10)).toEqual(['0:40', '0:43', '0:45']);
		expect(labels.at(-1)).toBe('11:40');
	});
});
