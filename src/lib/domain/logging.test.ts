import { describe, expect, test } from 'vitest';
import type { LogPlan, LogSet } from './log.js';
import {
	logState,
	planDone,
	presetPace,
	presetReps,
	presetWeight,
	REPS_OPTIONS,
	repsChanges,
	repsValue,
	restEnded,
	startTime
} from './logging.js';
import { entry, MIN, running, set, T, unclocked } from './log-fixtures.js';

describe('the state of the page', () => {
	const page = { review: false, long: false, lookedAt: T + MIN, skippedId: null };

	test('ready before the first set', () => {
		expect(logState(null, page)).toEqual({ kind: 'ready' });
		expect(logState(entry(), page)).toEqual({ kind: 'ready' });
	});

	test('running, and stale only if it was so when the user looked', () => {
		const a = running();
		const whole = entry({ sets: [a] });
		expect(logState(whole, page)).toEqual({ kind: 'running', set: a });
		expect(logState(whole, { ...page, lookedAt: T + 31 * MIN })).toEqual({ kind: 'stale', set: a });
		expect(logState(whole, { ...page, lookedAt: T + 30 * MIN }).kind).toBe('running');
		expect(logState(whole, { ...page, lookedAt: T + 31 * MIN, long: true }).kind).toBe('running');
		expect(logState({ ...whole, finishedAt: T + 5 }, page).kind).toBe('running');
		expect(logState({ ...whole, finishedAt: T + 5 }, { ...page, review: true }).kind).toBe(
			'running'
		);
	});

	test('resting after a clocked set, until skipped', () => {
		const whole = entry({ sets: [set()] });
		expect(logState(whole, page)).toEqual({ kind: 'resting', after: whole.sets[0] });
		expect(logState(whole, { ...page, skippedId: 'a' })).toEqual({ kind: 'ready' });
		expect(logState(whole, { ...page, skippedId: 'b' }).kind).toBe('resting');
		const written = entry({ sets: [set(), unclocked({ id: 'b', createdAt: T + MIN })] });
		expect(logState(written, page)).toEqual({ kind: 'ready' });
	});

	test('no rest after a walk', () => {
		const whole = entry({ logType: 'walk', sets: [set({ reps: null })] });
		expect(logState(whole, page)).toEqual({ kind: 'stopped', after: whole.sets[0] });
		expect(logState({ ...whole, finishedAt: T + MIN }, page)).toEqual({ kind: 'ended' });
		const written = entry({ logType: 'walk', sets: [unclocked({ reps: null })] });
		expect(logState(written, page)).toEqual({ kind: 'ready' });
	});

	test('ended, or open for review', () => {
		const whole = entry({ finishedAt: T + MIN, sets: [set()] });
		expect(logState(whole, page)).toEqual({ kind: 'ended' });
		expect(logState(whole, { ...page, review: true })).toEqual({ kind: 'review' });
	});
});

const of = (...reps: (number | null)[]): LogSet[] =>
	reps.map((count, n) => set({ id: String(n), reps: count }));
const failure = set({ reps: 15, toFailure: true });

test('the reps wheel offers failure, then 1 to 40', () => {
	expect(REPS_OPTIONS).toHaveLength(41);
	expect(REPS_OPTIONS[0]).toEqual({ value: 'failure', label: 'to failure' });
	expect(REPS_OPTIONS[1]).toEqual({ value: '1', label: '1' });
	expect(REPS_OPTIONS[40]).toEqual({ value: '40', label: '40' });
});

test.each<[string, LogSet[], LogSet[], number | null, string]>([
	['the set before', of(8), of(10, 9), 5, '8'],
	['failure before', [failure], of(10, 9), 5, 'failure'],
	['the first of last time', [], of(10, 9), 5, '10'],
	['failure last time', [], [failure], 5, 'failure'],
	['the same number of last time', of(null), of(10, 9), 5, '9'],
	['the target', [], [], 5, '5'],
	['nothing known', [], [], null, '10'],
	['more than the wheel holds', of(55), [], null, '40'],
	['a target beyond the wheel', [], [], 60, '40']
])('reps open at %s', (_name, sets, last, targetLow, value) => {
	expect(presetReps(sets, last, targetLow)).toBe(value);
});

test('the reps of the suggestion win over last time, not over the set before', () => {
	expect(presetReps([], of(10, 9), 5, 6)).toBe('6');
	expect(presetReps([], [failure], 5, 6)).toBe('6');
	expect(presetReps(of(7), of(10, 9), 5, 6)).toBe('7');
	expect(presetReps(of(null), of(10, 9), 5, 6)).toBe('6');
	expect(presetReps([failure], of(10, 9), 5, 6)).toBe('failure');
	expect(presetReps([], of(10, 9), 5, null)).toBe('10');
});

test('the weight opens at the set before, else last time, else the lightest', () => {
	const weights = [15_000, 20_000, 40_000, 45_000].map((weightG) => ({ weightG, perEnd: [] }));
	const at = (...grams: (number | null)[]) =>
		grams.map((weightG, n) => set({ id: String(n), weightG }));
	expect(presetWeight(at(40_000), at(20_000), weights)).toBe(40_000);
	expect(presetWeight([], at(20_000, 45_000), weights)).toBe(20_000);
	expect(presetWeight(at(null), at(20_000, 45_000), weights)).toBe(45_000);
	expect(presetWeight(at(null, null, null), at(20_000, 45_000), weights)).toBe(45_000);
	expect(presetWeight([], [], weights)).toBe(15_000);
	expect(presetWeight(at(42_500), [], weights)).toBe(40_000);
	expect(presetWeight(at(5000), [], weights)).toBe(15_000);
	expect(presetWeight(at(40_000), [], [])).toBeNull();
	const both = { planned: 45_000, suggested: 20_000 };
	expect(presetWeight(at(40_000), [], weights, both)).toBe(40_000);
	expect(presetWeight([], at(40_000), weights, both)).toBe(45_000);
	expect(presetWeight([], at(40_000), weights, { planned: 42_500 })).toBe(40_000);
	expect(presetWeight([], at(40_000), weights, { planned: null, suggested: 20_000 })).toBe(20_000);
	expect(presetWeight([], at(40_000), weights, { suggested: null })).toBe(40_000);
	const dumbbell = [0, 10_000, 20_000].map((weightG) => ({ weightG, perEnd: [] }));
	expect(presetWeight([], [], dumbbell)).toBe(10_000);
	expect(presetWeight(at(0), [], dumbbell)).toBe(0);
	expect(presetWeight([], [], [dumbbell[0]])).toBe(0);
});

test('the pace opens at the set before, else last time, else easy', () => {
	const brisk = [set({ pace: 'brisk' })];
	expect(presetPace([set({ pace: 'easy' })], brisk)).toBe('easy');
	expect(presetPace([], brisk)).toBe('brisk');
	expect(presetPace([], [])).toBe('easy');
});

test('what the reps wheel saves', () => {
	expect(repsChanges('failure')).toEqual({ reps: null, toFailure: true });
	expect(repsChanges('12')).toEqual({ reps: 12, toFailure: false });
});

test('the end of the rest is told once, and not minutes later', () => {
	const end = T + 120_000;
	expect(restEnded(T, 120, end - 1000, end - 1)).toBe(false);
	expect(restEnded(T, 120, end - 1, end)).toBe(true);
	expect(restEnded(T, 120, end, end + 250)).toBe(false);
	expect(restEnded(T, 120, end - 5000, end + 10_000)).toBe(true);
	expect(restEnded(T, 120, end - 5000, end + 10_001)).toBe(false);
});

test('the reps wheel stands where the saved set says', () => {
	expect(repsValue(set({ reps: 12 }))).toBe('12');
	expect(repsValue(set({ reps: null, toFailure: true }))).toBe('failure');
	expect(repsValue(set({ reps: null }))).toBe('none');
});

test('a set starts after every start and stop that is known', () => {
	const ahead = entry({ sets: [set({ stoppedAt: T + 2 * MIN })] });
	expect(startTime([], T)).toBe(T);
	expect(startTime([ahead], T + 3 * MIN)).toBe(T + 3 * MIN);
	expect(startTime([entry(), ahead], T + MIN)).toBe(T + 2 * MIN + 1);
	expect(startTime([entry({ sets: [running(), unclocked()] })], T)).toBe(T + 1);
	const written = unclocked({ createdAt: T + MIN });
	expect(startTime([entry({ sets: [written] })], T)).toBe(T + MIN + 1);
});

test('the plan has its sets once they were stopped', () => {
	const item = {
		id: 'i',
		exerciseId: 'pushup',
		sets: 3,
		targetLow: 5,
		targetHigh: 8,
		weightG: null
	};
	const day = '2026-12-25';
	const plan: LogPlan = { item, position: 1, total: 5, day, entries: [], next: null };
	const done = of(5, 5, 5);
	expect(planDone(done.slice(1), plan)).toBe(false);
	expect(planDone(done, plan)).toBe(true);
	expect(planDone([...done.slice(1), running({ id: 'r' })], plan)).toBe(false);
	expect(planDone([...done, running({ id: 'r' })], plan)).toBe(true);
	expect(planDone(done, null)).toBe(false);
});
