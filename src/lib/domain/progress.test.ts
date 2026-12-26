import { describe, expect, test } from 'vitest';
import type { LogType } from './exercise.js';
import type { LogSet } from './log.js';
import { entry, MIN, running, set, T, unclocked } from './log-fixtures.js';
import { chartPoints, liftedG, weekNumbers, type Measure } from './progress.js';

const lift = (kg: number, reps: number | null, fields: Partial<LogSet> = {}) =>
	set({ weightG: kg * 1000, reps, ...fields });

test('the numbers of a week', () => {
	const on = (id: string, day: string, count: number) =>
		entry({
			id,
			day,
			sets: Array.from({ length: count }, (_, n) =>
				set({ id: `${id}${n}`, startedAt: T + n * 2 * MIN, stoppedAt: T + n * 2 * MIN + MIN })
			)
		});
	const entries = [
		on('A', '2026-12-21', 3),
		on('B', '2026-12-21', 2),
		on('C', '2026-12-23', 4),
		on('D', '2026-12-20', 9)
	];
	const days = ['2026-12-21', '2026-12-22', '2026-12-23'];
	// 5 + 3 minutes, then 7.
	expect(weekNumbers(days, entries)).toEqual({ activeDays: 2, sets: 9, minutes: 15 });
	expect(weekNumbers(days, [])).toEqual({ activeDays: 0, sets: 0, minutes: 0 });
});

test('the weight lifted in a set', () => {
	expect(liftedG(lift(40, 10), 'barbell', false)).toBe(400_000);
	expect(liftedG(lift(10, 10), 'dumbbell_pair', false)).toBe(200_000);
	expect(liftedG(lift(10, 10), 'dumbbell_pair', true)).toBe(400_000);
	expect(liftedG(lift(10, 10), 'dumbbell_single', false)).toBe(100_000);
	expect(liftedG(lift(10, null), 'barbell', false)).toBe(0);
	expect(liftedG(set({ weightG: null }), 'barbell', false)).toBe(0);
});

describe('the points of a chart', () => {
	const today = '2026-12-25';
	const points = (
		logType: LogType,
		days: Record<string, LogSet[]>,
		{ measure = 'best', from = '2026-12-01' }: { measure?: Measure; from?: string } = {}
	) =>
		chartPoints(
			Object.entries(days).map(([day, sets], n) =>
				entry({ id: `E${n}`, day: day.slice(0, 10), logType, load: 'barbell', sets })
			),
			{ logType, measure, eachSide: false, from, today }
		);

	test('one a day, by the kind of the exercise', () => {
		const days = {
			'2026-12-20': [lift(50, 5)],
			'2026-12-10': [lift(40, 10), lift(45, 8)],
			'2026-12-10 again': [lift(42.5, 2)]
		};
		expect(points('weight_reps', days)).toEqual([
			{ day: '2026-12-10', value: 45_000 },
			{ day: '2026-12-20', value: 50_000 }
		]);
		expect(points('weight_reps', days, { measure: 'total' })).toEqual([
			{ day: '2026-12-10', value: 845_000 },
			{ day: '2026-12-20', value: 250_000 }
		]);
		expect(points('reps', { '2026-12-10': [set({ reps: 8 }), set({ reps: 11 })] })).toEqual([
			{ day: '2026-12-10', value: 11 }
		]);
		const held = [30, 45].map((s) => unclocked({ durationMs: s * 1000 }));
		for (const type of ['time', 'weight_time'] as const) {
			expect(points(type, { '2026-12-10': held })).toEqual([{ day: '2026-12-10', value: 45_000 }]);
		}
	});

	test('held with a weight: the longest, and with how much', () => {
		const held = (kg: number, s: number) => unclocked({ durationMs: s * 1000, weightG: kg * 1000 });
		const days = { '2026-12-10': [held(20, 30), held(10, 45), held(12, 45)] };
		expect(points('weight_time', days)).toEqual([
			{ day: '2026-12-10', value: 45_000, weightG: 12_000 }
		]);
	});

	test('a day without the number is left out', () => {
		const days = {
			'2026-12-10': [lift(40, null, { toFailure: true })],
			'2026-12-11': [lift(40, null)],
			'2026-12-12': [running({ weightG: 40_000 })]
		};
		expect(points('weight_reps', days)).toEqual([{ day: '2026-12-10', value: 40_000 }]);
		expect(points('weight_reps', days, { measure: 'total' })).toEqual([]);
	});

	test('from the first day on, not from the one before', () => {
		const days = { '2026-12-09': [lift(40, 5)], '2026-12-10': [lift(45, 5)] };
		expect(points('weight_reps', days, { from: '2026-12-10' })).toEqual([
			{ day: '2026-12-10', value: 45_000 }
		]);
	});

	test('walks: the time of each whole week, on its Monday', () => {
		const walk = (minutes: number) => [unclocked({ reps: null, durationMs: minutes * MIN })];
		const days = {
			'2026-11-25': walk(10),
			'2026-12-01': walk(20),
			'2026-12-03': walk(30),
			'2026-12-15': walk(40)
		};
		const from = (day: string) => points('walk', days, { from: day });
		const week = (day: string, minutes: number) => ({ day, value: minutes * MIN });
		// The 2nd is a Wednesday; its week begins on the last day of November.
		const since = [
			week('2026-11-30', 50),
			week('2026-12-07', 0),
			week('2026-12-14', 40),
			{ ...week('2026-12-21', 0), untilToday: true }
		];
		expect(from('2026-12-02')).toEqual(since);
		expect(from('2026-10-01')).toEqual([week('2026-11-23', 10), ...since]);
		expect(from('2026-12-22')).toEqual([]);
		expect(points('walk', {})).toEqual([]);
	});
});
