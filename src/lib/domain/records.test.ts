import { describe, expect, test } from 'vitest';
import type { LogType } from './exercise.js';
import type { LogSet } from './log.js';
import { entry, running, set, unclocked } from './log-fixtures.js';
import { beats, bestOf, bestText, mergeBest, recordSet, type Best } from './records.js';

const lift = (kg: number, reps: number | null, toFailure = false) =>
	set({ weightG: kg * 1000, reps, toFailure });
const reps = (count: number | null, toFailure = false) => set({ reps: count, toFailure });
const hold = (s: number | null) => unclocked({ reps: null, durationMs: s === null ? s : s * 1000 });
const carry = (kg: number, s: number) =>
	unclocked({ reps: null, durationMs: s * 1000, weightG: kg * 1000 });
const best = (fields: Partial<Best>): Best => ({
	weightG: null,
	reps: null,
	durationMs: null,
	...fields
});
const carried = (kg: number, s: number) => best({ weightG: kg * 1000, durationMs: s * 1000 });
const kg60 = (count: number | null) => best({ weightG: 60_000, reps: count });

const CASES: [name: string, type: LogType, sets: LogSet[], best: Best | null][] = [
	['the heaviest', 'weight_reps', [lift(40, 12), lift(60, 5), lift(60, 8), lift(50, 10)], kg60(8)],
	['to failure alone', 'weight_reps', [lift(60, null, true), lift(55, 8)], kg60(null)],
	['to failure and a number', 'weight_reps', [lift(60, null, true), lift(60, 8)], kg60(8)],
	['a weight without reps', 'weight_reps', [lift(70, null), lift(60, 5)], kg60(5)],
	['reps without a weight', 'weight_reps', [reps(12)], null],
	['most reps', 'reps', [reps(12), reps(15, true), reps(null, true)], best({ reps: 15 })],
	['only to failure', 'reps', [reps(null, true)], null],
	['the longest', 'time', [hold(30), hold(90), hold(null)], best({ durationMs: 90_000 })],
	['with a weight', 'weight_time', [hold(30), hold(90)], best({ durationMs: 90_000 })],
	['a running set', 'reps', [running({ reps: 20 }), reps(5)], best({ reps: 5 })],
	['a deleted set', 'reps', [set({ reps: 20, deletedAt: 1 }), reps(5)], best({ reps: 5 })],
	['nothing', 'reps', [], null],
	['a walk', 'walk', [hold(1800)], null]
];

test.each(CASES)('the best: %s', (_, type, sets, expected) => {
	expect(bestOf(type, sets)).toEqual(expected);
	expect(bestOf(type, sets.toReversed())).toEqual(expected);
});

test('two bests make one', () => {
	expect(mergeBest('weight_reps', kg60(8), kg60(9))).toEqual(kg60(9));
	expect(mergeBest('weight_reps', kg60(null), kg60(1))).toEqual(kg60(1));
	expect(mergeBest('weight_reps', best({ weightG: 62_500, reps: 1 }), kg60(9))).toMatchObject({
		weightG: 62_500
	});
	expect(mergeBest('reps', null, best({ reps: 3 }))).toEqual(best({ reps: 3 }));
	expect(mergeBest('reps', best({ reps: 3 }), null)).toEqual(best({ reps: 3 }));
	expect(mergeBest('reps', null, null)).toBeNull();
});

test('strictly more beats it', () => {
	const against = (record: Best) => (one: LogSet) => beats('weight_reps', one, record);
	const eight = against(kg60(8));
	expect([lift(62.5, 1), lift(60, 9), lift(62.5, null, true)].map(eight)).toEqual([
		true,
		true,
		true
	]);
	expect([lift(60, 8), lift(55, 20), lift(60, null, true)].map(eight)).toEqual([
		false,
		false,
		false
	]);
	expect(beats('time', hold(95), best({ durationMs: 90_000 }))).toBe(true);
	expect(beats('walk', hold(95), best({ durationMs: 90_000 }))).toBe(false);
});

test('to failure without a number, reps at that weight have nothing to beat', () => {
	const failure = lift(60, null, true);
	expect(beats('weight_reps', lift(60, 1), kg60(null))).toBe(false);
	expect(beats('weight_reps', failure, kg60(8))).toBe(false);
	expect(beats('weight_reps', lift(62.5, 1), kg60(null))).toBe(true);
	// The known count from before stays the one to beat.
	const known = bestOf('weight_reps', [lift(60, 8), failure])!;
	expect(beats('weight_reps', lift(60, 8), known)).toBe(false);
	expect(beats('weight_reps', lift(60, 9), known)).toBe(true);
});

describe('held or carried with a weight', () => {
	test('longer with no less weight, or heavier for at least half the time', () => {
		const record = (kg: number, s: number) => beats('weight_time', carry(kg, s), carried(20, 60));
		expect([record(20, 61), record(25, 61), record(25, 30)]).toEqual([true, true, true]);
		expect([record(20, 60), record(15, 90), record(25, 29)]).toEqual([false, false, false]);
	});

	test('the best is the last one that was a record', () => {
		const of = (...sets: LogSet[]) => bestOf('weight_time', sets);
		expect(of(carry(20, 60), carry(25, 30), carry(20, 90))).toEqual(carried(25, 30));
		expect(of(carry(20, 90), carry(25, 30), carry(20, 60))).toEqual(carried(20, 90));
		expect(mergeBest('weight_time', carried(20, 60), carried(25, 30))).toEqual(carried(25, 30));
		expect(mergeBest('weight_time', carried(20, 60), carried(25, 29))).toEqual(carried(20, 60));
	});
});

describe('the set with a record', () => {
	const of = (...sets: LogSet[]) =>
		entry({
			logType: 'weight_reps',
			sets: sets.map((one, n) => ({ ...one, id: `s${n}`, createdAt: n }))
		});
	const three = [lift(60, 9), lift(60, 9), lift(65, 3)];

	test('only the best of those that beat all before', () => {
		expect(recordSet(of(...three), kg60(8))).toBe('s2');
		expect(recordSet(of(three[2], three[0]), kg60(8))).toBe('s0');
		expect(recordSet(of(...three), null)).toBeNull();
		expect(recordSet(null, kg60(8))).toBeNull();
	});

	test('to failure without a number first, then known counts', () => {
		const failure = lift(60, null, true);
		expect(recordSet(of(failure, lift(60, 5)), kg60(null))).toBeNull();
		expect(recordSet(of(failure, lift(60, 5), lift(60, 6)), kg60(null))).toBe('s2');
		expect(recordSet(of(failure, lift(60, 8)), kg60(8))).toBeNull();
		// More weight than ever is a record, however many there were.
		expect(recordSet(of(lift(62.5, null, true), lift(62.5, 5)), kg60(8))).toBe('s0');
	});

	test('they follow a correction', () => {
		expect(recordSet(of(three[1], three[2]), kg60(9))).toBe('s1');
		expect(recordSet(of(three[0], three[1], lift(55, 3)), kg60(8))).toBe('s0');
	});
});

test('in words', () => {
	expect(bestText('weight_reps', kg60(8), true)).toBe('60 kg × 8');
	expect(bestText('weight_reps', kg60(null), true)).toBe('60 kg');
	expect(bestText('weight_reps', kg60(8), false)).toBe('60 kg fără bară × 8');
	expect(bestText('reps', best({ reps: 15 }), true)).toBe('15 repetări');
	expect(bestText('reps', best({ reps: 1 }), true)).toBe('1 repetare');
	expect(bestText('time', best({ durationMs: 90_000 }), true)).toBe('1:30');
	expect(bestText('weight_time', carried(10, 90), true)).toBe('1:30 cu 10 kg');
	expect(bestText('weight_time', carried(10, 90), false)).toBe('1:30 cu 10 kg fără bară');
	expect(bestText('weight_time', best({ durationMs: 90_000 }), true)).toBe('1:30');
});
