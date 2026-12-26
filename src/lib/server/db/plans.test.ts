import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { T, TZ } from '../../domain/log-fixtures.js';
import type { PlanInput, PlanItem } from '../../domain/plan.js';
import { writeEntry, writeSet } from './log.js';
import { deletePlan, readFavourites, readPlan, writePlan } from './plans.js';
import { createTestDb } from './testing.js';

const TODAY = '2026-12-25';
const YESTERDAY = '2026-12-24';
const TOMORROW = '2026-12-26';

let db: DatabaseSync;
let close: () => void;
beforeEach(() => ({ db, close } = createTestDb()));

const rows = (table: string) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
/** The log, which no write of a plan may touch. */
let before: unknown[];
beforeEach(() => {
	const id = randomUUID();
	const facts = { exerciseId: 'pushup', exerciseName: '', logType: 'reps', load: 'none' } as const;
	const times = { startedAt: T, createdAt: T, at: T };
	writeEntry(db, id, { ...facts, ...times, barCounted: true, planItemId: 'i1' }, T, TZ);
	writeSet(db, randomUUID(), { entryId: id, reps: 5, createdAt: T, at: T }, T);
	before = [rows('entries'), rows('sets')];
});
afterEach(() => {
	expect([rows('entries'), rows('sets')]).toEqual(before);
	close();
});

const item = (id: string, exerciseId: string, fields: Partial<PlanItem> = {}): PlanItem => ({
	id,
	exerciseId,
	sets: 3,
	targetLow: 5,
	targetHigh: 8,
	weightG: null,
	...fields
});
const ofDay = (day: string, ...items: PlanItem[]): PlanInput => ({
	day,
	name: null,
	minutes: 60,
	items
});
const favourite = (name: string, ...items: PlanItem[]): PlanInput => ({
	day: null,
	name,
	minutes: null,
	items
});
const write = (id: string, input: PlanInput, today = TODAY, now = T) =>
	writePlan(db, id, input, today, now);
const everything = () => [rows('plans'), rows('plan_items')];

const ENDED = 'Ziua planului s-a încheiat.';
const TAKEN = 'Ai deja un plan pentru azi, făcut pe alt ecran.';

describe('the plan of the day', () => {
	test('is read as it was written, items in order', () => {
		const items = [item('i2', 'squat', { weightG: 40_000 }), item('i1', 'pushup')];
		const written = write('p', ofDay(TODAY, ...items));
		const plan = { ...ofDay(TODAY, ...items), id: 'p', createdAt: T, updatedAt: T };
		expect(written).toEqual({ status: 200, plan });
		expect(readPlan(db, TODAY)).toEqual(plan);
		expect(readPlan(db, YESTERDAY)).toBeNull();
	});

	test('a second write replaces the items', () => {
		write('p', ofDay(TODAY, item('i1', 'pushup'), item('i2', 'squat')));
		const items = [item('i3', 'bench'), item('i1', 'pushup', { sets: 5 })];
		write('p', { ...ofDay(TODAY, ...items), minutes: null }, TODAY, T + 5);
		expect(readPlan(db, TODAY)).toEqual({
			...ofDay(TODAY, ...items),
			minutes: null,
			id: 'p',
			createdAt: T,
			updatedAt: T + 5
		});
		write('p', ofDay(TODAY), TODAY, T);
		expect(readPlan(db, TODAY)?.updatedAt).toBeGreaterThan(T + 5);
	});

	test('only one a day', () => {
		write('p', ofDay(TODAY, item('i1', 'pushup')));
		const stored = everything();
		const first = readPlan(db, TODAY);
		expect(write('q', ofDay(TODAY, item('i9', 'squat')))).toEqual({
			status: 409,
			error: TAKEN,
			plan: first
		});
		expect(everything()).toEqual(stored);
	});

	test('only for today', () => {
		write('old', ofDay(YESTERDAY, item('i1', 'pushup')), YESTERDAY);
		const stored = everything();
		const ended = { status: 409, error: ENDED, plan: null };
		expect(write('old', ofDay(YESTERDAY))).toEqual(ended);
		expect(write('old', ofDay(TODAY))).toEqual(ended);
		expect(write('new', ofDay(YESTERDAY))).toEqual(ended);
		expect(write('new', ofDay(TOMORROW))).toEqual(ended);
		expect(everything()).toEqual(stored);
		write('now', ofDay(TODAY));
		expect(write('old', ofDay(YESTERDAY))).toMatchObject({ error: ENDED, plan: { id: 'now' } });
	});

	test('deleted, it is gone for good', () => {
		write('p', ofDay(TODAY, item('i1', 'pushup')));
		expect(deletePlan(db, 'p', T)).toBe(true);
		expect(deletePlan(db, 'p', T)).toBe(true);
		expect(deletePlan(db, 'unknown', T)).toBe(false);
		expect(readPlan(db, TODAY)).toBeNull();
		expect(write('p', ofDay(TODAY))).toMatchObject({ status: 409, plan: null });
		expect(write('q', ofDay(TODAY))).toMatchObject({ status: 200 });
		expect(write('p', ofDay(TODAY))).toMatchObject({ status: 409, plan: { id: 'q' } });
	});
});

test('what is refused leaves nothing behind', () => {
	write('p', ofDay(TODAY, item('i1', 'pushup')));
	write('f', favourite('Picioare', item('i2', 'squat')));
	const stored = everything();
	const many = Array.from({ length: 21 }, (_, index) => item(`n${index}`, `e${index}`));
	for (const input of [
		ofDay(TODAY, item('i2', 'squat')),
		ofDay(TODAY, item('n1', 'pushup'), item('n1', 'squat')),
		ofDay(TODAY, item('n1', 'pushup'), item('n2', 'pushup')),
		ofDay(TODAY, ...many),
		ofDay(TODAY, item('n1', 'gone')),
		// An id never changes its kind.
		favourite('Azi', item('n1', 'pushup'))
	]) {
		expect(write('p', input)).toEqual({ status: 400, error: expect.any(String) as string });
	}
	expect(write('f', ofDay(TODAY))).toMatchObject({ status: 400 });
	expect(everything()).toEqual(stored);
});

describe('favourites', () => {
	test('by name, which two may share', () => {
		write('1', favourite('Spate', item('i1', 'pushup')));
		write('2', favourite('Împins'));
		write('3', favourite('Spate'), TODAY, T + 1);
		expect(readFavourites(db).map(({ id, name }) => [id, name])).toEqual([
			['2', 'Împins'],
			['1', 'Spate'],
			['3', 'Spate']
		]);
		expect(readPlan(db, TODAY)).toBeNull();
	});

	test('one stays as it is when its copy changes', () => {
		write('f', favourite('Spate', item('i1', 'pushup')));
		const [stored] = readFavourites(db);
		write('p', ofDay(TOMORROW, item('n1', 'pushup', { sets: 9 })), TOMORROW);
		expect(readFavourites(db)).toEqual([stored]);
	});

	test('can be renamed on any day, and deleted', () => {
		write('f', favourite('Spate', item('i1', 'pushup')));
		expect(write('f', favourite('Tras', item('i1', 'pushup')), TOMORROW)).toMatchObject({
			status: 200,
			plan: { name: 'Tras', createdAt: T }
		});
		expect(deletePlan(db, 'f', T)).toBe(true);
		expect(readFavourites(db)).toEqual([]);
		expect(write('f', favourite('Tras'))).toMatchObject({ status: 409, plan: null });
	});
});

test('an exercise that left the catalog is left out', () => {
	write('p', ofDay(TODAY, item('i1', 'pushup'), item('i2', 'squat')));
	db.prepare(
		`INSERT INTO plan_items (id, plan_id, position, exercise_id, sets, target_low, target_high)
		 VALUES ('gone', 'p', -1, 'gone', 3, 5, 8)`
	).run();
	expect(readPlan(db, TODAY)?.items.map(({ id }) => id)).toEqual(['i1', 'i2']);
});
