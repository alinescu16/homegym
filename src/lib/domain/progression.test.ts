import { describe, expect, test } from 'vitest';
import { entry, MIN, running, set, T } from './log-fixtures.js';
import type { EntryWithSets, LogSet } from './log.js';
import { lastWeight, suggestionText, suggestNext } from './progression.js';

const target = { targetLow: 8, targetHigh: 10 };
const buildable = (...kg: number[]) => kg.map((each) => ({ weightG: each * 1000, perEnd: [] }));
const weights = buildable(...Array.from({ length: 29 }, (_, index) => 15 + index * 5));

/** `F`: "to failure" without a number; `F10`: with one; `?`: no reps at all. */
type Reps = number | 'F' | 'F10' | '?';
const sets = (kg: number | null, ...reps: Reps[]): Partial<LogSet>[] =>
	reps.map((each) => ({
		weightG: kg === null ? null : kg * 1000,
		reps: typeof each === 'number' ? each : each === 'F10' ? 10 : null,
		toFailure: each === 'F' || each === 'F10'
	}));
const done = (fields: Partial<LogSet>[], more: Partial<EntryWithSets> = {}): EntryWithSets =>
	entry({ ...more, sets: fields.map((each, index) => set({ id: `s${index}`, ...each })) });

const FIRST = 'Prima dată: începe ușor.';
const ALL = 'Ai făcut toate repetările.';
const MORE = 'Încă o repetare față de data trecută.';
const HARD = 'Data trecută a fost greu. Rămâi aici.';
const TOO_HARD = 'Data trecută a fost prea greu. Coboară puțin.';
const STAY = 'Rămâi la greutatea asta.';
const MISS = 'Ai rămas sub 8 repetări. Mai încearcă.';
const TWICE = 'De două ori sub 8 repetări. Coboară puțin.';
const FAR = 'Ai rămas mult sub 8 repetări. Coboară puțin.';
const big = (kg: number) =>
	`Încă o repetare: următoarea greutate, ${String(kg).replace('.', ',')} kg, e un pas mare.`;
const heavy = (kg: number) =>
	`Încă o repetare: ${String(kg).replace('.', ',')} kg a fost prea greu.`;

const fine = done(sets(60, 9, 9, 9));
const missed = done(sets(60, 9, 9, 7));
const hard = { feel: 'hard' } as const;

type Case = [string, EntryWithSets[], number, number, string];
const next = (history: EntryWithSets[], from = weights, now = T) =>
	suggestNext(history, target, from, now);
const check = ([, history, kg, targetReps, reason]: Case, from = weights) =>
	expect(next(history, from)).toEqual({ weightG: kg * 1000, targetReps, reason });

test.each<Case>([
	['nothing yet', [], 15, 8, FIRST],
	['only sets without a weight', [done(sets(null, 10, 10))], 15, 8, FIRST],
	['all reached', [done(sets(60, 10, 10, 10))], 65, 8, ALL],
	['a step under 15%', [done(sets(35, 10, 10, 10))], 40, 8, ALL],
	['too hard, all reached', [done(sets(60, 10, 10, 10), hard)], 60, 10, HARD],
	['the heaviest', [done(sets(155, 10, 10, 10))], 155, 11, MORE],
	['the heaviest, at the end', [done(sets(155, 13, 13, 13))], 155, 13, STAY],
	['between', [done(sets(60, 10, 9, 8))], 60, 9, MORE],
	['one to failure', [done(sets(60, 10, 10, 'F'))], 60, 10, STAY],
	['one to failure, counted', [done(sets(60, 10, 10, 'F10'))], 65, 8, ALL],
	['one without reps', [done(sets(60, 10, 10, '?'))], 60, 10, STAY],
	['only to failure', [done(sets(60, 'F', 'F'))], 60, 8, STAY],
	['a miss', [done(sets(60, 10, 9, 7)), fine], 60, 8, MISS],
	['a miss after nothing', [done(sets(60, 10, 9, 7))], 60, 8, MISS],
	['two misses', [done(sets(60, 10, 9, 7)), missed], 55, 8, TWICE],
	[
		'two misses, with one between that says nothing',
		[done(sets(60, 10, 9, 7)), done(sets(null, 10)), missed],
		55,
		8,
		TWICE
	],
	['the lightest, missed twice', [done(sets(15, 7)), done(sets(15, 7))], 15, 8, MISS],
	['up from what can not be built', [done(sets(62.5, 10, 10))], 65, 8, ALL],
	['on from what can not be built', [done(sets(62.5, 9, 9))], 60, 10, MORE]
])('%s', (...given) => check(given));

describe('the main weight is the heaviest with real work', () => {
	test.each<Case>([
		['after a warm-up', [done([...sets(40, 10), ...sets(60, 10, 10)])], 65, 8, ALL],
		['after more warm-up than work', [done([...sets(40, 9, 9, 9), ...sets(60, 10)])], 65, 8, ALL],
		['a light warm-up set', [done([...sets(40, 5), ...sets(60, 10, 10)])], 65, 8, ALL],
		['half of the target is enough', [done([...sets(55, 10), ...sets(60, 4)])], 60, 8, MISS],
		['less is not', [done([...sets(55, 10), ...sets(60, 3)])], 55, 11, heavy(60)],
		['a try at the end', [done([...sets(60, 9, 9), ...sets(70, 2)]), fine], 60, 10, MORE],
		['a bad day', [done([...sets(40, 8), ...sets(60, 3, 3)]), fine], 60, 8, MISS],
		['nothing real, for the first time', [done(sets(60, 3, 2))], 55, 8, FAR]
	])('%s', (...given) => check(given));

	test('timed work by its seconds', () => {
		const carry = { targetLow: 30, logType: 'weight_time' } as const;
		const timed = (kg: number, seconds: number) => ({
			...sets(kg, '?')[0],
			stoppedAt: T + seconds * 1000
		});
		expect(lastWeight([done([timed(20, 40), timed(30, 15), timed(40, 14)])], carry)).toBe(30_000);
		expect(lastWeight([done([timed(40, 5)]), done([timed(25, 30)])], carry)).toBe(25_000);
		expect(lastWeight([], carry)).toBeNull();
		expect(lastWeight([fine], { targetLow: 8, logType: 'weight_reps' })).toBe(60_000);
	});
});

describe('a big jump is earned with extra reps', () => {
	const steps = buildable(20, 23, 28.75, 43, 100);
	test.each<Case>([
		['exactly 15%', [done(sets(20, 10, 10))], 23, 8, ALL],
		['25%', [done(sets(23, 10, 10))], 23, 11, big(28.75)],
		['25%, one set short', [done(sets(23, 12, 11))], 23, 12, big(28.75)],
		['25%, earned', [done(sets(23, 12, 12))], 28.75, 8, ALL],
		['up to 50%', [done(sets(28.75, 13, 13))], 28.75, 14, big(43)],
		['up to 50%, earned', [done(sets(28.75, 14, 14))], 43, 8, ALL],
		['above', [done(sets(43, 17, 17))], 43, 18, big(100)],
		['above, earned', [done(sets(43, 18, 18))], 100, 8, ALL]
	])('%s', (...given) => check(given, steps));

	test('never more than 20 reps, unless the target itself is higher', () => {
		const ask = (targetLow: number, targetHigh: number, ...reps: number[]) =>
			suggestNext([done(sets(43, ...reps))], { targetLow, targetHigh }, steps, T)?.weightG;
		expect(ask(10, 15, 19)).toBe(43_000);
		expect(ask(10, 15, 20)).toBe(100_000);
		expect(ask(20, 25, 24)).toBe(43_000);
		expect(ask(20, 25, 25)).toBe(100_000);
	});

	test('a failed first try goes back and asks for two more', () => {
		const earned = done(sets(23, 12, 12));
		const failed = done(sets(28.75, 3, 2), hard);
		check(['', [failed, earned], 23, 13, heavy(28.75)], steps);
		// The warm-up of the failed try isn't the weight to go on from.
		check(['', [done([...sets(20, 8), ...sets(28.75, 3)]), earned], 23, 13, heavy(28.75)], steps);
		check(['', [done(sets(23, 13, 13)), failed, earned], 23, 14, heavy(28.75)], steps);
		check(['', [done(sets(23, 14, 14)), failed, earned], 28.75, 8, ALL], steps);
		check(['', [failed, done(sets(23, 14, 14)), failed, earned], 23, 15, heavy(28.75)], steps);
		// Once it was done, the failures before are forgotten.
		const since = [done(sets(23, 12, 12)), done(sets(28.75, 8, 8)), failed, earned];
		check(['', since, 28.75, 8, ALL], steps);
	});

	test('where no more reps can be asked, once more after the failure', () => {
		const light = buildable(5, 10);
		const full = done(sets(5, 20, 20));
		const failed = done(sets(10, 3));
		const again = 'Mai fă o dată toate repetările: 10 kg a fost prea greu.';
		check(['', [full], 10, 8, ALL], light);
		check(['', [failed, full], 5, 20, again], light);
		// The good sets before the try, on the same day, don't count as new.
		check(['', [done([...sets(5, 20), ...sets(10, 3)]), full], 5, 20, again], light);
		check(['', [done(sets(5, 20, 19)), failed, full], 5, 20, heavy(10)], light);
		check(['', [full, failed, full], 10, 8, ALL], light);
		check(['', [failed, full, failed, full], 5, 20, again], light);
	});

	test('also after a small step', () => {
		const history = [done(sets(65, 2)), done(sets(60, 10, 10))];
		check(['', history, 60, 11, heavy(65)]);
	});
});

describe('too hard', () => {
	test.each<Case>([
		['never more reps', [done(sets(60, 9, 9), hard)], 60, 9, HARD],
		['over the target', [done(sets(40, 13, 13), hard)], 40, 13, HARD],
		['under the target', [done(sets(60, 9, 7), hard)], 55, 8, TOO_HARD],
		['under the target at the lightest', [done(sets(15, 7), hard)], 15, 8, MISS],
		['only to failure', [done(sets(60, 'F'), hard)], 60, 8, HARD]
	])('%s', (...given) => check(given));
});

describe('after a break', () => {
	const DAY = 24 * 60 * MIN;
	const after = (days: number, history: EntryWithSets[], from = weights) =>
		next(history, from, T + days * DAY);
	const full = [done(sets(100, 10, 10))];

	test.each([
		[21, 105, ALL],
		[22, 90, 'Pauză de 3 săptămâni, o iei mai ușor.'],
		[42, 90, 'Pauză de 6 săptămâni, o iei mai ușor.'],
		[43, 80, 'Pauză de 6 săptămâni, o iei mai ușor.'],
		[90, 80, 'Pauză de 12 săptămâni, o iei mai ușor.'],
		[91, 60, 'Pauză de 13 săptămâni, o iei mai ușor.'],
		[365, 60, 'Pauză de 52 de săptămâni, o iei mai ușor.']
	])('of %i days', (days, kg, reason) => {
		expect(after(days, full)).toEqual({ weightG: kg * 1000, targetReps: 8, reason });
	});

	test('rounded down, never below the lightest', () => {
		expect(after(30, [done(sets(65, 10))])?.weightG).toBe(55_000);
		const reason = 'Pauză de 14 săptămâni, reia cu puține repetări.';
		expect(after(100, [done(sets(15, 10))])).toEqual({ weightG: 15_000, targetReps: 8, reason });
		// 0 kg is a bar nobody has weighed.
		expect(after(100, [done(sets(5, 10))], buildable(0, 5, 10))?.weightG).toBe(5000);
	});

	test('not heavier than without the break', () => {
		const misses = [done(sets(20, 7)), done(sets(20, 7))];
		expect(after(22, misses, buildable(10, 18, 20))?.weightG).toBe(18_000);
	});

	test('counts from the last time, also one that says nothing', () => {
		const light = done(sets(null, 10), { startedAt: T + 20 * DAY });
		expect(after(30, [light, ...full])?.weightG).toBe(105_000);
	});
});

test('with dumbbells whose bar has no weight', () => {
	const dumbbells = buildable(0, 5, 10);
	expect(suggestNext([done(sets(0, 10, 10, 10))], target, dumbbells, T)).toEqual({
		weightG: 0,
		targetReps: 11,
		reason: big(5)
	});
	// The page opens there too: Start and Stop shouldn't save 0 kg.
	expect(suggestNext([], target, dumbbells, T)?.weightG).toBe(5000);
});

test('a set that still runs is not judged', () => {
	const last = [set({ id: 'a', weightG: 60_000 }), running({ id: 'b', weightG: 60_000 })];
	expect(suggestNext([entry({ sets: last })], target, weights, T)).toMatchObject({
		weightG: 65_000
	});
});

test('nothing can be built', () => {
	expect(suggestNext([], target, [], T)).toBeNull();
	expect(suggestNext([fine], target, [], T)).toBeNull();
});

test('in one line', () => {
	expect(suggestionText({ weightG: 42_500, targetReps: 8, reason: ALL })).toBe(
		'Propunere: 42,5 kg × 8. Ai făcut toate repetările.'
	);
});
