import { describe, expect, test } from 'vitest';
import { createTestDb } from '../server/db/testing.js';
import { buildContext } from '../server/advice/question.js';
import { allow, made } from './advice-fixtures.js';
import { completeByRules, nothingText } from './complete.js';
import { MUSCLES, type Muscle } from './exercise.js';
import { T, TZ } from './log-fixtures.js';
import { checkRules, DEFAULT_LIMITS, planMinutes } from './rules.js';

const sets = (all: number, some: Partial<Record<Muscle, number>> = {}) =>
	({ ...Object.fromEntries(MUSCLES.map((muscle) => [muscle, all])), ...some }) as Record<
		Muscle,
		number
	>;

const press = allow(made('press'), 40_000);
const row = allow(made('row', { pattern: 'pull', mainMuscles: ['back'] }), 40_000);
const squat = allow(made('squat', { pattern: 'squat', mainMuscles: ['quads'] }), 40_000);

type Input = Parameters<typeof completeByRules>[0];
const propose = (allowed: Input['allowed'], more: Partial<Input> = {}) =>
	completeByRules({
		minutes: 60,
		most: 8,
		allowed,
		week: sets(0),
		day: sets(0),
		patterns: [],
		familiar: new Set(),
		limits: DEFAULT_LIMITS,
		...more
	});
const ids = (...given: Parameters<typeof propose>) =>
	propose(...given).map(({ exerciseId }) => exerciseId);

describe('with the real catalog and an empty log', () => {
	const { db, close } = createTestDb();
	const { rules } = buildContext(db, 'complete', 40, T, TZ);
	close();
	const byId = new Map(rules.allowed.map((each) => [each.exercise.id, each.exercise]));

	test.each([10, 20, 40, 60, 90])('%i minutes', (minutes) => {
		const drafts = completeByRules({ ...rules, minutes });
		expect(drafts.length).toBeGreaterThanOrEqual(1);
		expect(drafts.length).toBeLessThanOrEqual(8);
		const items = drafts.map((draft) => ({
			exercise: byId.get(draft.exerciseId)!,
			sets: draft.sets!,
			targetLow: draft.targetLow!,
			targetHigh: draft.targetHigh!,
			weightG: draft.weightG,
			logged: 0,
			done: false
		}));
		expect(items.every(({ exercise }) => exercise.countsSets)).toBe(true);
		const patterns = items.map(({ exercise }) => exercise.pattern);
		expect(new Set(patterns).size).toBe(patterns.length);
		expect(planMinutes(items)).toBeLessThanOrEqual(minutes);
		if (minutes > 10) expect(patterns).toEqual(expect.arrayContaining(['push', 'pull']));
		const warnings = checkRules({
			today: '2026-12-25',
			days: [],
			firstDay: null,
			limits: DEFAULT_LIMITS,
			musclesOf: (id) => {
				const { mainMuscles: main, helpMuscles: help } = byId.get(id)!;
				return { main, help };
			},
			patternOf: (id) => byId.get(id)?.pattern,
			plan: {
				minutes,
				items,
				weights: Object.fromEntries(
					rules.allowed.map(({ exercise, weights }) => [exercise.load, weights])
				) as never
			}
		});
		expect(warnings).toEqual([]);
		expect(completeByRules({ ...rules, minutes })).toEqual(drafts);
	});
});

test('the missing side comes first, unless its muscle has had enough today', () => {
	const room = { minutes: 9, patterns: ['push' as const] };
	expect(ids([press, row, squat], { ...room, week: sets(5, { quads: 0 }) })).toEqual(['row']);
	expect(ids([press, row, squat], { ...room, day: sets(0, { back: 10 }) })).not.toContain('row');
	expect(ids([press, row, squat], { ...room, patterns: ['pull'] })).toEqual(['press']);
});

test('nothing when every muscle has had enough, or when nothing fits', () => {
	const REST = 'Săptămâna asta ai lucrat destul fiecare mușchi. Odihna e și ea antrenament.';
	const NONE = 'Nu am găsit un exercițiu potrivit pentru timpul și limitele de azi.';
	expect(propose([press, row], { week: sets(10) })).toEqual([]);
	expect(nothingText(sets(10), DEFAULT_LIMITS, MUSCLES)).toBe(REST);
	expect(propose([press, row], { minutes: 2 })).toEqual([]);
	expect(propose([press, row], { day: sets(10) })).toEqual([]);
	const week = sets(10, { calves: 9.5 });
	expect(nothingText(week, DEFAULT_LIMITS, MUSCLES)).toBe(NONE);
	expect(nothingText(week, DEFAULT_LIMITS, ['chest', 'back'])).toBe(REST);
});

test('the day never goes over its limit', () => {
	expect(ids([press], { day: sets(0, { chest: 8 }) })).toEqual([]);
	expect(ids([press], { day: sets(0, { chest: 7 }) })).toEqual(['press']);
	const helped = allow(made('dip', { mainMuscles: ['triceps'], helpMuscles: ['chest'] }));
	expect(ids([helped], { day: sets(0, { chest: 9 }) })).toEqual([]);
});

test('no more exercises than asked for', () => {
	expect(ids([press, row, squat])).toHaveLength(3);
	expect(ids([press, row, squat], { most: 2 })).toEqual(['press', 'row']);
	expect(ids([press, row, squat], { most: 0 })).toEqual([]);
});

test('fewer sets when time is short, but at least two', () => {
	// 60 s, then 36 s of work and 90 s of rest for each set.
	expect(propose([press], { minutes: 6 })[0].sets).toBe(3);
	expect(propose([press], { minutes: 5 })[0].sets).toBe(2);
	expect(propose([press], { minutes: 3 })).toEqual([]);
	expect(propose([allow(made('one', { sets: 1 }))], { minutes: 2 })[0].sets).toBe(1);
});

test('what is advanced and what is a bother', () => {
	const hard = allow(made('hard', { level: 3 }));
	const jump = allow(made('jump', { explosive: true, pattern: 'squat' }));
	expect(ids([hard, jump])).toEqual([]);
	expect(ids([hard, jump], { familiar: new Set(['hard', 'jump']) })).toHaveLength(2);
	const rare = allow(made('band', { use: 'rare' }));
	expect(ids([rare, press])).toEqual(['press']);
	expect(ids([rare])).toEqual(['band']);
});

test('the order: heavy, explosive, the rest, core', () => {
	const given = [
		allow(made('plank', { pattern: 'core', mainMuscles: ['core'] })),
		allow(made('curl', { pattern: 'arms', mainMuscles: ['biceps'] })),
		allow(made('swing', { pattern: 'hinge', explosive: true, mainMuscles: ['glutes'] })),
		allow(made('squat', { pattern: 'squat', heavy: true, mainMuscles: ['quads'] }))
	];
	expect(ids(given, { familiar: new Set(['swing']) })).toEqual(['squat', 'swing', 'curl', 'plank']);
});

test('the reason has the numbers of the week as it is', () => {
	const [first, second] = propose([row, press], { week: sets(0, { back: 3, chest: 4.5 }) });
	expect(first).toEqual({
		action: 'add',
		exerciseId: 'row',
		withExerciseId: null,
		sets: 3,
		targetLow: 8,
		targetHigh: 10,
		weightG: 40_000,
		reason: 'Spatele are 3 seturi săptămâna asta, sub ținta de 10.'
	});
	expect(second.reason).toBe('Pieptul are 4,5 seturi săptămâna asta, sub ținta de 10.');
});

test('the pelvic floor has no weekly aim', () => {
	const kegel = allow(made('kegel', { mainMuscles: ['pelvic'] }));
	expect(ids([kegel])).toEqual([]);
	const bridge = allow(made('bridge', { mainMuscles: ['pelvic', 'glutes'] }));
	expect(ids([bridge], { day: sets(0, { pelvic: 30 }) })).toEqual(['bridge']);
	expect(propose([bridge])[0].reason).toMatch(/^Fesierii/);
	expect(nothingText(sets(10, { pelvic: 0 }), DEFAULT_LIMITS, MUSCLES)).toBe(
		nothingText(sets(10), DEFAULT_LIMITS, MUSCLES)
	);
});
