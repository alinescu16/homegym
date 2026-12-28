import { describe, expect, test } from 'vitest';
import { addDays } from './day.js';
import type { ExerciseSummary } from './exercise.js';
import { entry, running, set, T, unclocked } from './log-fixtures.js';
import {
	checkRules,
	coldStart,
	dayCounts,
	DEFAULT_LIMITS,
	itemSeconds,
	muscleSentence,
	planMinutes,
	remainingSets,
	volume,
	type Limits,
	type PlannedExercise,
	type RulesInput,
	type SetCount
} from './rules.js';

const today = '2026-12-25';

function exercise(id: string, fields: Partial<ExerciseSummary> = {}): ExerciseSummary {
	return {
		id,
		name: id[0].toUpperCase() + id.slice(1),
		styles: [],
		gear: [],
		area: '',
		level: 1,
		logType: 'weight_reps',
		load: 'barbell',
		eachSide: false,
		sets: 3,
		targetLow: 5,
		targetHigh: 8,
		mainMuscles: [],
		helpMuscles: [],
		pattern: 'other',
		heavy: false,
		explosive: false,
		countsSets: true,
		replaces: [],
		hidden: false,
		restS: 120,
		defaultRestS: 120,
		missing: [],
		use: 'use',
		...fields
	};
}

const ALL = Object.fromEntries(
	[
		exercise('press', {
			pattern: 'push',
			mainMuscles: ['chest'],
			helpMuscles: ['triceps', 'shoulders']
		}),
		exercise('dip', { pattern: 'push', mainMuscles: ['triceps'] }),
		exercise('raise', { pattern: 'push', mainMuscles: ['shoulders'] }),
		exercise('row', { pattern: 'pull', mainMuscles: ['back'] }),
		exercise('pulldown', { pattern: 'pull', mainMuscles: ['back'] }),
		exercise('shrug', { pattern: 'pull', mainMuscles: ['back'] }),
		exercise('lift', { pattern: 'hinge', heavy: true, mainMuscles: ['glutes', 'hamstrings'] }),
		exercise('thrust', { pattern: 'hinge', heavy: true, mainMuscles: ['glutes'] }),
		exercise('jump', { pattern: 'squat', explosive: true, mainMuscles: ['glutes'] }),
		exercise('bridge', { pattern: 'hinge', mainMuscles: ['glutes'] }),
		exercise('curl', { pattern: 'arms', mainMuscles: ['biceps'] }),
		exercise('kegel', { mainMuscles: ['pelvic'] }),
		exercise('jog', {
			pattern: 'cardio',
			logType: 'time',
			countsSets: false,
			mainMuscles: ['quads']
		}),
		exercise('stretch', {
			pattern: 'mobility',
			logType: 'time',
			countsSets: false,
			mainMuscles: ['glutes']
		})
	].map((one) => [one.id, one])
);

const musclesOf: RulesInput['musclesOf'] = (id) => {
	const found = ALL[id];
	if (!found) return undefined;
	const { countsSets, mainMuscles: main, helpMuscles: help } = found;
	return countsSets ? { main, help } : { main: [], help: [] };
};
const patternOf = (id: string) => ALL[id]?.pattern;

/** `half` sets that only help the chest: with it a half can be made. */
const helper = exercise('helper', { helpMuscles: ['chest'] });
ALL.helper = helper;
const chest = (sets: number): SetCount[] => [
	{ exerciseId: 'press', sets: Math.floor(sets) },
	...(sets % 1 ? [{ exerciseId: 'helper', sets: 1 }] : [])
];

/** Days by how far back they are. */
function input(days: Record<number, SetCount[]>, more: Partial<RulesInput> = {}): RulesInput {
	return {
		today,
		days: Object.entries(days).map(([ago, counts]) => ({
			day: addDays(today, -Number(ago)),
			counts
		})),
		firstDay: null,
		limits: DEFAULT_LIMITS,
		musclesOf,
		patternOf,
		...more
	};
}

function item(id: string, fields: Partial<PlannedExercise> = {}): PlannedExercise {
	return {
		exercise: ALL[id],
		sets: 3,
		targetLow: 5,
		targetHigh: 8,
		weightG: null,
		logged: 0,
		done: false,
		...fields
	};
}

const weights = {
	barbell: [15_000, 40_000],
	zbar: [],
	landmine: [],
	dumbbell_pair: [],
	dumbbell_single: [],
	plate: [],
	neckstrap: [],
	wristroller: [],
	none: []
};
const plan = (items: PlannedExercise[], minutes: number | null = null) => ({
	plan: { items, minutes, weights }
});
/** The warnings about the chest or about none of the muscles, by id. */
const of = (id: string, given: RulesInput) =>
	checkRules(given).filter((warning) => warning.id === id);
const texts = (id: string, given: RulesInput) => of(id, given).map(({ text }) => text);

test('volume counts whole sets for main muscles and halves for helping ones', () => {
	const total = volume([{ exerciseId: 'press', sets: 3 }], musclesOf);
	expect(total).toMatchObject({ chest: 3, triceps: 1.5, shoulders: 1.5, back: 0 });
	const nothing = volume(
		[
			{ exerciseId: 'jog', sets: 3 },
			{ exerciseId: 'gone', sets: 3 }
		],
		musclesOf
	);
	expect(Object.values(nothing).every((sets) => sets === 0)).toBe(true);
});

test('the sets of a day, one row per exercise', () => {
	const entries = [
		entry({ sets: [set({ id: 'a' }), set({ id: 'b', deletedAt: T }), running({ id: 'c' })] }),
		entry({ id: 'B', sets: [unclocked()] }),
		entry({ id: 'C', exerciseId: 'row', sets: [set()] }),
		entry({ id: 'D', exerciseId: 'jog', sets: [running()] }),
		entry({ id: 'E', exerciseId: 'curl', deletedAt: T, sets: [set()] })
	];
	expect(dayCounts(entries)).toEqual([
		{ exerciseId: 'pushup', sets: 2 },
		{ exerciseId: 'row', sets: 1 }
	]);
});

test('how a muscle and its sets are said', () => {
	expect(muscleSentence('chest', 'has', 12)).toBe('Pieptul are 12 seturi');
	expect(muscleSentence('shoulders', 'had', 1)).toBe('Umerii au avut un set');
	expect(muscleSentence('back', 'had', 20)).toBe('Spatele a avut 20 de seturi');
	expect(muscleSentence('quads', 'has', 10.5)).toBe('Coapsele (față) au 10,5 seturi');
	expect(muscleSentence('calves', 'has', 20.5)).toBe('Gambele au 20,5 seturi');
	expect(muscleSentence('core', 'has', 0.5)).toBe('Abdomenul are 0,5 seturi');
});

test('the pelvic floor may be trained every day', () => {
	const kegel = [{ exerciseId: 'kegel', sets: 15 }];
	expect(volume(kegel, musclesOf).pelvic).toBe(15);
	expect(checkRules(input({ 0: kegel, 1: kegel, 2: kegel, 3: kegel }))).toEqual([]);
});

describe('one muscle', () => {
	test('too much in a day', () => {
		expect(of('day_too_much', input({ 0: chest(10) }))).toEqual([]);
		expect(of('day_too_much', input({ 0: chest(10.5) }))).toEqual([
			{
				id: 'day_too_much',
				text: 'Pieptul are 10,5 seturi azi, peste limita de 10.',
				exerciseIds: []
			}
		]);
	});

	test('too much in seven days', () => {
		const spread = { 0: chest(5), 3: chest(5), 5: chest(5) };
		expect(texts('week_too_much', input({ ...spread, 6: chest(5) }))).toEqual([]);
		expect(texts('week_too_much', input({ ...spread, 6: chest(5), 7: chest(5) }))).toEqual([]);
		expect(texts('week_too_much', input({ ...spread, 6: chest(5.5) }))).toEqual([
			'Pieptul are 20,5 seturi în ultimele 7 zile, peste limita de 20.'
		]);
		expect(texts('week_too_much', input({ ...spread, 6: chest(7) }))).toEqual([
			'Pieptul are 22 de seturi în ultimele 7 zile, peste limita de 20.'
		]);
	});

	test('no recovery between two days', () => {
		const two = (yesterday: number, now: number) =>
			texts('no_recovery', input({ 1: chest(yesterday), 0: chest(now) }));
		expect(two(5, 9)).toEqual([]);
		expect(two(9, 5)).toEqual([]);
		expect(texts('no_recovery', input({ 2: chest(9), 0: chest(9) }))).toEqual([]);
		expect(two(5.5, 5.5)).toEqual(['Pieptul are 5,5 seturi azi, după 5,5 ieri.']);
		expect(two(7, 6)).toEqual(['Pieptul are 6 seturi azi, după 7 ieri.']);
	});
});

describe('growing too fast', () => {
	const START = 'Săptămâna asta faci mult peste obicei: ';
	/** Today is a Friday: this week began 4 days ago, the ones before 11, 18 and 25. */
	const weeks = (now: SetCount[], ...before: SetCount[][]): Record<number, SetCount[]> =>
		Object.fromEntries([now, ...before].map((counts, index) => [7 * index, counts]));
	const usual = (sets: number) => [chest(sets), chest(sets), chest(sets)];
	const grown = (days: Record<number, SetCount[]>, more: Partial<RulesInput> = {}) =>
		texts('too_fast', input(days, more));
	const more = (exerciseId: string, sets: number) => ({ exerciseId, sets });

	test('from 12 sets and 60% on', () => {
		const text = `${START}pieptul 16 seturi față de 10.`;
		expect(grown(weeks(chest(16), ...usual(10)))).toEqual([text]);
		expect(grown(weeks(chest(15.5), ...usual(10)))).toEqual([]);
		expect(grown(weeks(chest(11.5), ...usual(2)))).toEqual([]);
		expect(grown(weeks(chest(12), ...usual(7.5)))).toHaveLength(1);
		expect(grown(weeks(chest(12)))).toEqual([]);
	});

	test('against the last three weeks with training', () => {
		const days = weeks(chest(16), chest(12), [], chest(10), [], chest(8), chest(40));
		expect(grown(days)).toEqual([`${START}pieptul 16 seturi față de 10.`]);
		expect(grown(weeks(chest(30), chest(5), chest(5)))).toEqual([]);
		// Too long ago to say what is usual.
		expect(grown({ 0: chest(30), 63: chest(5), 70: chest(5), 77: chest(5) })).toEqual([]);
		// From Monday on.
		expect(grown({ ...weeks(chest(8), ...usual(10)), 4: chest(8) })).toHaveLength(1);
		expect(grown({ ...weeks(chest(8), ...usual(10)), 5: chest(8) })).toEqual([]);
	});

	test('one line for all muscles, naming the two that grew most', () => {
		const before = [1, 2, 3].map(() => [more('press', 8), more('row', 5)]);
		expect(grown(weeks([more('press', 15), more('row', 14)], ...before))).toEqual([
			`${START}spatele 14 seturi față de 5 și pieptul 15 seturi față de 8.`
		]);
		const now = [more('press', 15), more('row', 14), more('curl', 12)];
		expect(grown(weeks(now, ...before))).toEqual([
			`${START}bicepsul 12 seturi față de 0, spatele 14 seturi față de 5 și altele.`
		]);
	});

	test('not once dismissed this week, nor on a day that rests the muscle', () => {
		const days = weeks(chest(16), ...usual(10));
		expect(grown(days, { quietWeek: '2026-12-21' })).toEqual([]);
		expect(grown(days, { quietWeek: '2026-12-14' })).toHaveLength(1);
		const rested = { ...weeks([more('row', 3)], ...usual(10)), 2: chest(16) };
		expect(grown(rested)).toEqual([]);
	});

	test('names the item of the plan that does it', () => {
		const days = { ...weeks([], ...usual(8)), 2: chest(9) };
		const added = (...items: PlannedExercise[]) => of('too_fast', input(days, plan(items)));
		expect(added(item('press', { sets: 2 }))).toEqual([]);
		expect(added(item('row'), item('press', { sets: 4 }))).toMatchObject([
			{ exerciseIds: ['press'] }
		]);
	});
});

describe('the balance of a plan', () => {
	const PULL = 'Ai numai împingeri. Adaugă și un exercițiu de tras.';
	const PUSH = 'Ai numai trageri. Adaugă și un exercițiu de împins.';
	const balance = (ids: string[], days: Record<number, SetCount[]> = {}) =>
		texts('unbalanced', input(days, plan(ids.map((id) => item(id)))));

	test.each([
		[['press', 'dip'], []],
		[['press', 'dip', 'jog'], []],
		[['press', 'dip', 'raise', 'row'], []],
		[['curl', 'lift', 'bridge'], []],
		[['press', 'dip', 'raise'], [PULL]],
		[['press', 'dip', 'curl'], [PULL]],
		[['row', 'pulldown', 'shrug'], [PUSH]]
	])('%j', (ids, expected) => {
		expect(balance(ids)).toEqual(expected);
	});

	test('what was done today can be the other side; yesterday can not', () => {
		const row = [{ exerciseId: 'row', sets: 1 }];
		expect(balance(['press', 'dip', 'raise'], { 0: row })).toEqual([]);
		expect(balance(['press', 'dip', 'raise'], { 1: row })).toEqual([PULL]);
	});
});

describe('the order of a plan', () => {
	const order = (...items: PlannedExercise[]) => of('wrong_order', input({}, plan(items)));

	test('good', () => {
		expect(order(item('bridge', { sets: 2 }), item('lift'))).toEqual([]);
		expect(order(item('press'), item('lift'))).toEqual([]);
		expect(order(item('thrust'), item('lift'))).toEqual([]);
		expect(order(item('jump'), item('lift'))).toEqual([]);
		expect(order(item('stretch'), item('lift'))).toEqual([]);
		expect(order(item('lift'), item('bridge'), item('jog'))).toEqual([]);
		expect(order(item('bridge'), item('lift', { done: true, logged: 3 }))).toEqual([]);
		expect(order(item('jog', { done: true, logged: 1 }), item('lift'))).toEqual([]);
		expect(order(item('bridge', { done: true, logged: 3 }), item('lift'))).toEqual([]);
	});

	test('lighter work for the same muscles comes first', () => {
		const text = 'Pune Lift înaintea exercițiilor mai ușoare pentru aceiași mușchi.';
		expect(order(item('bridge'), item('lift'))).toEqual([
			{ id: 'wrong_order', text, exerciseIds: ['lift'] }
		]);
		expect(order(item('bridge'), item('jump'))).toHaveLength(1);
	});

	test('cardio comes first', () => {
		expect(order(item('jog', { sets: 1 }), item('press'), item('lift'))).toEqual([
			{ id: 'wrong_order', text: 'Pune Lift înainte de cardio.', exerciseIds: ['lift'] }
		]);
	});
});

describe('time', () => {
	const timed = exercise('hold', { logType: 'time', restS: 45 });

	test('of an item', () => {
		expect(itemSeconds(item('press'))).toBe(60 + 3 * 26 + 240);
		const sides = exercise('sides', { eachSide: true });
		expect(itemSeconds(item('press', { exercise: sides }))).toBe(60 + 3 * 52 + 240);
		const hold = item('press', { exercise: timed, targetLow: 30, targetHigh: 45 });
		expect(itemSeconds(hold)).toBe(60 + 112.5 + 90);
		expect(planMinutes([item('press'), hold])).toBe(11);
		expect(planMinutes([])).toBe(0);
	});

	test('longer than the minutes chosen', () => {
		const long = (seconds: number, minutes: number | null) =>
			of(
				'too_long',
				input(
					{},
					plan(
						[
							item('jog', {
								sets: 1,
								targetLow: seconds - 60,
								targetHigh: seconds - 60,
								done: true
							})
						],
						minutes
					)
				)
			);
		expect(long(3600, 60)).toEqual([]);
		expect(long(9000, null)).toEqual([]);
		expect(long(3601, 60)).toEqual([
			{
				id: 'too_long',
				text: 'Planul ține cam 61 min, mai mult decât cele 60 alese.',
				exerciseIds: []
			}
		]);
	});
});

test('what is missing', () => {
	const missing = (...items: PlannedExercise[]) => of('missing_gear', input({}, plan(items)));
	expect(missing(item('lift'), item('press', { weightG: 40_000 }))).toEqual([]);
	const squat = exercise('squat', { name: 'Barbell back squat', missing: ['rack'] });
	const inclined = exercise('incline', { missing: ['bench', 'rack'] });
	expect(
		missing(
			item('lift', { exercise: squat }),
			item('lift', { exercise: inclined }),
			item('lift', { weightG: 42_500 })
		)
	).toEqual([
		{
			id: 'missing_gear',
			text: 'Pentru Barbell back squat îți lipsește: Rack.',
			exerciseIds: ['squat']
		},
		{
			id: 'missing_gear',
			text: 'Pentru Incline îți lipsesc: Bancă, Rack.',
			exerciseIds: ['incline']
		},
		{
			id: 'missing_gear',
			text: 'Lift: 42,5 kg nu se poate face cu discurile tale.',
			exerciseIds: ['lift']
		}
	]);
	expect(missing(item('lift', { weightG: 42_500, done: true }))).toEqual([]);
});

test('a heavy exercise begun cold', () => {
	const heavy = { heavy: true };
	const HOUR = 60 * 60_000;
	expect(coldStart(heavy, T, T + HOUR - 1)).toBeNull();
	expect(coldStart({ heavy: false }, null, T)).toBeNull();
	const warning = {
		id: 'cold_start',
		text: 'Începe cu câteva repetări doar cu bara.',
		exerciseIds: []
	};
	expect(coldStart(heavy, T, T + HOUR)).toEqual(warning);
	expect(coldStart(heavy, null, T)).toEqual(warning);
});

describe('what is left of the plan counts too', () => {
	const flye = exercise('flye', { mainMuscles: ['chest'], pattern: 'push' });
	ALL.flye = flye;
	const day = (logged: number, ...items: PlannedExercise[]) =>
		of('day_too_much', input({ 0: chest(logged) }, plan(items)));

	test('only the sets not done yet', () => {
		expect(remainingSets(item('press', { logged: 1 }))).toBe(2);
		expect(remainingSets(item('press', { logged: 4 }))).toBe(0);
		expect(remainingSets(item('press', { logged: 1, done: true }))).toBe(0);
		expect(day(8, item('press', { logged: 1 }))).toEqual([]);
		expect(day(10, item('press', { logged: 1, done: true }))).toEqual([]);
	});

	test('the item that crosses the limit is named, and none when the log did', () => {
		expect(day(9, item('press', { logged: 1 }))).toEqual([
			{
				id: 'day_too_much',
				text: 'Pieptul are 11 seturi azi, peste limita de 10.',
				exerciseIds: ['press']
			}
		]);
		expect(day(6, item('press'), item('flye'))).toMatchObject([{ exerciseIds: ['flye'] }]);
		expect(day(11, item('press'), item('flye'))).toMatchObject([{ exerciseIds: [] }]);
	});

	test('in the other volume checks as well', () => {
		const items = plan([item('press'), item('flye')]);
		expect(of('week_too_much', input({ 3: chest(15) }, items))).toMatchObject([
			{ exerciseIds: ['flye'] }
		]);
		expect(of('no_recovery', input({ 1: chest(6) }, items))).toMatchObject([
			{ exerciseIds: ['flye'] }
		]);
	});
});

test('an empty log says nothing', () => {
	const zero = Object.fromEntries(Object.keys(DEFAULT_LIMITS).map((key) => [key, 0]));
	for (const limits of [DEFAULT_LIMITS, zero as Limits]) {
		expect(checkRules(input({}, { limits }))).toEqual([]);
	}
});

test('warnings come in the order of the checks, then of the muscles', () => {
	const much = [
		{ exerciseId: 'row', sets: 21 },
		{ exerciseId: 'press', sets: 21 }
	];
	expect(checkRules(input({ 0: much })).map(({ id, text }) => [id, text.split(' ')[0]])).toEqual([
		['day_too_much', 'Pieptul'],
		['day_too_much', 'Spatele'],
		['day_too_much', 'Umerii'],
		['day_too_much', 'Tricepsul'],
		['week_too_much', 'Pieptul'],
		['week_too_much', 'Spatele']
	]);
});
