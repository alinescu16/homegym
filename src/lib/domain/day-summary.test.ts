import { expect, test } from 'vitest';
import { dayName, daySummary, entryMs, muscleSets } from './day-summary.js';
import type { Muscle } from './exercise.js';
import { entry, MIN, running, set, T, unclocked } from './log-fixtures.js';

const DAY = '2026-12-25';
const lasting = (ms: number) => entry({ sets: [set({ stoppedAt: T + ms })] });

test('an entry lasts from its first start to its last stop', () => {
	const two = [set(), set({ id: 'b', startedAt: T + 3 * MIN, stoppedAt: T + 4 * MIN })];
	expect(entryMs(entry({ sets: two }))).toBe(4 * MIN);
	expect(entryMs(entry({ sets: [...two, running({ id: 'c', startedAt: T + 9 * MIN })] }))).toBe(
		4 * MIN
	);
	expect(entryMs(entry({ sets: [running()] }))).toBe(0);
	expect(entryMs(entry({ sets: [...two, unclocked({ id: 'd', durationMs: 9 * MIN })] }))).toBe(
		4 * MIN
	);
	expect(entryMs(entry())).toBe(0);
});

test('without the clock its durations count, else 2 minutes per set', () => {
	const timed = [unclocked({ durationMs: MIN }), unclocked({ id: 'b', durationMs: 5000 })];
	expect(entryMs(entry({ sets: timed }))).toBe(65_000);
	expect(entryMs(entry({ sets: [...timed, unclocked({ id: 'c' })] }))).toBe(65_000);
	expect(entryMs(entry({ sets: [unclocked(), unclocked({ id: 'b' })] }))).toBe(4 * MIN);
});

test('a day is empty, active, or full from half an hour', () => {
	expect(daySummary(DAY, [])).toEqual({ day: DAY, sets: 0, minutes: 0, kind: 'empty' });
	expect(daySummary(DAY, [entry()]).kind).toBe('empty');
	expect(daySummary(DAY, [lasting(5000)])).toEqual({
		day: DAY,
		sets: 1,
		minutes: 1,
		kind: 'active'
	});
	expect(daySummary(DAY, [lasting(29.4 * MIN)])).toMatchObject({ minutes: 29, kind: 'active' });
	expect(daySummary(DAY, [lasting(29.5 * MIN)])).toMatchObject({ minutes: 30, kind: 'full' });
	expect(daySummary(DAY, [lasting(15.25 * MIN), lasting(14.25 * MIN)])).toMatchObject({
		sets: 2,
		minutes: 30,
		kind: 'full'
	});
	const yesterday = { ...lasting(MIN), day: '2026-12-24' };
	expect(daySummary(DAY, [yesterday]).kind).toBe('empty');
});

test('each set counts once for every main muscle', () => {
	const main: Record<string, Muscle[]> = {
		press: ['triceps', 'chest'],
		squat: ['quads'],
		curl: ['biceps']
	};
	const sets = (count: number) => Array.from({ length: count }, (_, n) => set({ id: String(n) }));
	const entries = [
		entry({ exerciseId: 'press', sets: sets(3) }),
		entry({ exerciseId: 'squat', sets: sets(5) }),
		entry({ exerciseId: 'curl', sets: sets(3) }),
		entry({ exerciseId: 'gone', sets: sets(2) })
	];
	expect(muscleSets(entries, (id) => main[id] ?? [])).toEqual([
		{ muscle: 'quads', sets: 5 },
		{ muscle: 'chest', sets: 3 },
		{ muscle: 'biceps', sets: 3 },
		{ muscle: 'triceps', sets: 3 }
	]);
});

test('a day is named by its date and what was done', () => {
	expect(dayName({ day: DAY, sets: 9, minutes: 41, kind: 'full' })).toBe(
		'25 decembrie, 9 seturi, 41 min'
	);
	expect(dayName({ day: DAY, sets: 1, minutes: 1, kind: 'active' })).toBe(
		'25 decembrie, 1 set, 1 min'
	);
	expect(dayName({ day: DAY, sets: 0, minutes: 0, kind: 'empty' })).toBe('25 decembrie');
});
