import { describe, expect, test } from 'vitest';
import {
	adviceWarnings,
	applyAdvice,
	checkAnswer,
	type AdviceDraft,
	type AdviceItem,
	type AdviceKind
} from './advice.js';
import { allow, made, planned } from './advice-fixtures.js';
import type { PlanInput, PlanItem } from './plan.js';
import { checkRules, DEFAULT_LIMITS, type SetCount } from './rules.js';

const allowed = new Map(
	[
		allow(made('press'), 40_000),
		allow(made('row', { pattern: 'pull', mainMuscles: ['back'] }), 40_000),
		allow(made('pushup', { logType: 'reps', load: 'none' })),
		allow(made('many', { logType: 'reps', load: 'none', targetLow: 20, targetHigh: 30 })),
		allow(made('plank', { logType: 'time', load: 'none', targetLow: 30, targetHigh: 45 })),
		allow(made('walk', { logType: 'walk', load: 'none', targetLow: 1200, targetHigh: 3600 })),
		allow(made('stroll', { logType: 'walk', load: 'none', targetLow: 1200, targetHigh: 3600 })),
		allow(made('carry', { logType: 'weight_time', targetLow: 30, targetHigh: 45 }), 15_000),
		allow(made('nothing built'), null, [])
	].map((each) => [each.exercise.id, each])
);
const plan = ['dip', 'curl', 'squat', 'lift'].map((id) => planned(id));

const change = (action: string, exerciseId: string, more: object = {}) => ({
	action,
	exerciseId,
	reason: 'Așa e mai bine.',
	...more
});
const add = (exerciseId: string, more: object = {}) => change('add', exerciseId, more);
const checked = (kind: AdviceKind, items: object[], more: object = {}) =>
	checkAnswer(kind, { verdict: 'E bine.', items, ...more }, { allowed, plan, done: ['lift'] });
const kept = (kind: AdviceKind, ...items: object[]) =>
	checked(kind, items)?.items.map(({ action, exerciseId }) => `${action} ${exerciseId}`);
const first = (item: object): AdviceDraft => checked('complete', [item])!.items[0];

describe('an answer', () => {
	test.each<[string, unknown]>([
		['nothing', null],
		['a text', 'Sigur!'],
		['no verdict', { items: [] }],
		['no list', { verdict: 'E bine.' }],
		['a long verdict', { verdict: 'x'.repeat(201), items: [] }],
		['an empty verdict', { verdict: ' ', items: [] }],
		['an unknown action', { verdict: 'E bine.', items: [change('burn', 'dip')] }],
		['a long reason', { verdict: 'E bine.', items: [add('row', { reason: 'x'.repeat(161) })] }],
		['an empty reason', { verdict: 'E bine.', items: [add('row', { reason: '' })] }],
		['a weight in words', { verdict: 'E bine.', items: [add('row', { weightKg: 'mult' })] }]
	])('of the wrong shape: %s', (_, answer) => {
		expect(checkAnswer('review', answer, { allowed, plan, done: [] })).toBeNull();
	});

	test('no more changes than asked for', () => {
		const items = [add('row'), add('press'), change('remove', 'dip'), add('pushup')];
		expect(checked('review', items.slice(0, 3))?.items).toHaveLength(3);
		expect(checked('review', items)).toBeNull();
		const many = Array.from({ length: 9 }, () => add('row'));
		expect(checked('complete', many.slice(0, 8))?.items).toHaveLength(1);
		expect(checked('complete', many)).toBeNull();
	});

	test('the longest texts pass, counted by characters', () => {
		const answer = { verdict: '💪'.repeat(200), items: [add('row', { reason: 'ș'.repeat(160) })] };
		expect(checkAnswer('review', answer, { allowed, plan, done: [] })).not.toBeNull();
	});

	test('what makes no sense is left out', () => {
		const good = change('remove', 'curl');
		const only = ['remove curl'];
		expect(kept('review', add('invented'), good)).toEqual(only);
		expect(kept('review', add('dip'), good)).toEqual(only);
		expect(kept('review', add('row'), add('row'))).toEqual(['add row']);
		expect(kept('review', change('remove', 'row'), good)).toEqual(only);
		expect(kept('review', change('remove', 'lift'), good)).toEqual(only);
		expect(kept('review', change('swap', 'row', { withExerciseId: 'press' }), good)).toEqual(only);
		expect(kept('review', change('swap', 'dip', { withExerciseId: 'squat' }), good)).toEqual(only);
		expect(kept('review', change('swap', 'dip'), good)).toEqual(only);
		for (const withExerciseId of ['dip', 'lift', 'row', null]) {
			expect(kept('review', change('move', 'dip', { withExerciseId }), good)).toEqual(only);
		}
		expect(kept('review', good, change('swap', 'curl', { withExerciseId: 'row' }))).toEqual(only);
		expect(kept('review', good, change('move', 'dip', { withExerciseId: 'curl' }))).toEqual(only);
		expect(kept('review', change('swap', 'dip', { withExerciseId: 'row' }), add('row'))).toEqual([
			'swap dip'
		]);
		const move = change('move', 'dip', { withExerciseId: 'curl' });
		expect(kept('review', move, good)).toEqual(['move dip']);
		expect(kept('complete', good, change('swap', 'dip', { withExerciseId: 'row' }), add('row'))) //
			.toEqual(['add row']);
	});

	test('nothing to change is an opinion; only nonsense is not', () => {
		expect(checked('review', [])).toEqual({ verdict: 'E bine.', items: [] });
		expect(checked('review', [add('invented')])).toBeNull();
		expect(checked('complete', [])).toBeNull();
		expect(checked('complete', [add('invented')])).toBeNull();
	});

	test('a session only adds, each at its place, up to what the plan holds', () => {
		const before = (withExerciseId: string) => ({ withExerciseId });
		const items = [
			add('row', before('dip')),
			add('press', before('lift')),
			add('plank', before('invented')),
			change('remove', 'dip'),
			add('dip')
		];
		expect(
			checked('session', items)?.items.map(({ exerciseId, withExerciseId }) => [
				exerciseId,
				withExerciseId
			])
		).toEqual([
			['row', 'dip'],
			['press', null],
			['plank', null]
		]);
		expect(checked('complete', items.slice(0, 1))?.items[0].withExerciseId).toBeNull();
		expect(checked('session', [])).toBeNull();
		const ten = Array.from({ length: 10 }, () => add('row'));
		expect(checked('session', ten)?.items).toHaveLength(1);
		expect(checked('session', [...ten, add('press')])).toBeNull();
		const long = Array.from({ length: 19 }, (_, index) => planned(`p${index}`));
		const answer = { verdict: 'E bine.', items: [add('row'), add('press')] };
		expect(checkAnswer('session', answer, { allowed, plan: long, done: [] })?.items).toHaveLength(
			1
		);
	});

	test('a swap carries the dose of what comes, a move and a removal none', () => {
		const items = [
			change('swap', 'dip', { withExerciseId: 'row', sets: 4, weightKg: 35 }),
			change('move', 'squat', { withExerciseId: 'curl', sets: 4 })
		];
		expect(checked('review', items)?.items).toEqual([
			{
				action: 'swap',
				exerciseId: 'dip',
				withExerciseId: 'row',
				sets: 4,
				targetLow: 8,
				targetHigh: 10,
				weightG: 35_000,
				reason: 'Așa e mai bine.'
			},
			{
				action: 'move',
				exerciseId: 'squat',
				withExerciseId: 'curl',
				sets: null,
				targetLow: null,
				targetHigh: null,
				weightG: null,
				reason: 'Așa e mai bine.'
			}
		]);
	});

	test.each([
		[0, 1],
		[9, 6],
		[3.4, 3],
		[null, 3],
		[undefined, 3]
	])('%s sets are %i', (sets, expected) => {
		expect(first(add('row', { sets })).sets).toBe(expected);
	});

	test.each([
		['pushup', 2, 30, 4, 15],
		['pushup', 6, 12, 6, 12],
		['pushup', 12, 6, 8, 10],
		['pushup', null, 12, 8, 12],
		['pushup', undefined, undefined, 8, 10],
		['many', 20, 45, 20, 40],
		['plank', 1, 600, 15, 65],
		['plank', 32, 44, 30, 45],
		['stroll', 1000, 1830, 1020, 1860]
	])('%s: %s to %s is %i to %i', (id, targetLow, targetHigh, low, high) => {
		expect(first(add(id, { targetLow, targetHigh }))).toMatchObject({
			targetLow: low,
			targetHigh: high
		});
	});

	test.each([
		['row', 42, 40_000],
		['row', 37, 35_000],
		['row', 60, 40_000],
		['row', null, 40_000],
		['row', 3, 15_000],
		['row', -5, 15_000],
		['pushup', 20, null],
		['nothing built', 20, null],
		['carry', 100, 15_000]
	])('%s at %s kg is %s', (id, weightKg, expected) => {
		expect(first(add(id, { weightKg })).weightG).toBe(expected);
	});
});

const draft = (action: AdviceDraft['action'], exerciseId: string, withExerciseId?: string) => ({
	action,
	exerciseId,
	withExerciseId: withExerciseId ?? null,
	sets: 2,
	targetLow: 5,
	targetHigh: 6,
	weightG: 20_000,
	reason: 'Așa e mai bine.'
});
const planWith = (items: PlanItem[]): PlanInput => ({
	day: '2026-12-25',
	name: null,
	minutes: 60,
	items
});

describe('a change applied to the plan', () => {
	const given = planWith(plan);
	const apply = (item: AdviceDraft, to = given) => applyAdvice(to, item, () => 'new', ['lift']);
	const ids = (item: AdviceDraft) => apply(item)?.items.map(({ id }) => id);
	const incoming = { id: 'new', sets: 2, targetLow: 5, targetHigh: 6, weightG: 20_000 };

	test('each action', () => {
		const before = structuredClone(given);
		const [dip, curl, squat, lift] = plan.map(({ id }) => id);
		expect(ids(draft('add', 'row'))).toEqual([dip, curl, squat, lift, 'new']);
		expect(apply(draft('add', 'row'))?.items.at(-1)).toEqual({ ...incoming, exerciseId: 'row' });
		expect(ids(draft('add', 'row', 'curl'))).toEqual([dip, 'new', curl, squat, lift]);
		// Finished, or gone meanwhile.
		expect(ids(draft('add', 'row', 'lift'))).toEqual([dip, curl, squat, lift, 'new']);
		expect(ids(draft('add', 'row', 'gone'))).toEqual([dip, curl, squat, lift, 'new']);
		expect(ids(draft('remove', 'curl'))).toEqual([dip, squat, lift]);
		expect(ids(draft('swap', 'curl', 'row'))).toEqual([dip, 'new', squat, lift]);
		expect(apply(draft('swap', 'curl', 'row'))?.items[1]).toEqual({
			...incoming,
			exerciseId: 'row'
		});
		expect(ids(draft('move', 'squat', 'dip'))).toEqual([squat, dip, curl, lift]);
		expect(ids(draft('move', 'dip', 'squat'))).toEqual([curl, dip, squat, lift]);
		expect(given).toEqual(before);
	});

	test('nothing when it no longer fits', () => {
		for (const item of [
			draft('add', 'dip'),
			draft('remove', 'row'),
			draft('remove', 'lift'),
			draft('swap', 'row', 'press'),
			draft('swap', 'lift', 'press'),
			draft('swap', 'dip', 'curl'),
			draft('move', 'row', 'dip'),
			draft('move', 'dip', 'row'),
			draft('move', 'dip', 'lift'),
			draft('move', 'lift', 'dip'),
			draft('move', 'dip', 'dip')
		]) {
			expect(apply(item), JSON.stringify(item)).toBeNull();
		}
		const full = planWith(Array.from({ length: 20 }, (_, index) => planned(`x${index}`)));
		expect(apply(draft('add', 'row'), full)).toBeNull();
		expect(apply(draft('swap', 'x1', 'row'), full)).not.toBeNull();
	});
});

test('only the warnings that a proposal brings', () => {
	const today = '2026-12-25';
	const day: SetCount[] = [{ exerciseId: 'row', sets: 11 }];
	const check = (plan: PlanInput) =>
		checkRules({
			today,
			days: [{ day: today, counts: day }],
			firstDay: today,
			limits: DEFAULT_LIMITS,
			musclesOf: (id) =>
				id === 'row' ? { main: ['back'], help: [] } : { main: ['chest'], help: [] },
			plan: {
				minutes: null,
				items: plan.items.map((item) => ({
					...item,
					exercise: made(item.exerciseId),
					logged: 0,
					done: false
				})),
				weights: {} as never
			}
		});
	const given = planWith([planned('dip', { sets: 9 })]);
	const item = (fields: Partial<AdviceItem>): AdviceItem => ({
		...draft('add', 'press'),
		weightG: null,
		id: 'a',
		status: 'open',
		...fields
	});
	expect(check(given).map(({ id }) => id)).toEqual(['day_too_much']);
	expect(adviceWarnings(given, [item({})], check)).toEqual([
		{
			id: 'day_too_much',
			text: 'Pieptul are 11 seturi azi, peste limita de 10.',
			exerciseIds: ['press']
		}
	]);
	expect(adviceWarnings(given, [item({ sets: 1 })], check)).toEqual([]);
	expect(adviceWarnings(given, [item({ status: 'accepted' })], check)).toEqual([]);
});
