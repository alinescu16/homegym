import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { LogType } from '../../domain/exercise.js';
import { MIN, T, TZ } from '../../domain/log-fixtures.js';
import type { SetChanges } from '../../domain/log.js';
import type { Load } from '../../domain/plates.js';
import { bestOf } from '../../domain/records.js';
import { readDays, readLast, writeEntry, writeSet } from './log.js';
import { readBest, readRecords, readTop } from './progress.js';
import { seedYears } from './seed-years.js';
import { createTestDb } from './testing.js';

let db: DatabaseSync;
let close: () => void;
beforeEach(() => ({ db, close } = createTestDb()));
afterEach(() => close());

const NOW = T + 24 * 60 * MIN;

/** A finished entry; its sets are written without the clock. */
function log(
	id: string,
	exerciseId: string,
	at: number,
	sets: SetChanges[],
	barCounted = true
): void {
	const facts = { exerciseName: 'x', logType: 'reps' as LogType, load: 'none' as Load };
	writeEntry(
		db,
		id,
		{ exerciseId, ...facts, barCounted, startedAt: at, createdAt: at, at },
		NOW,
		TZ
	);
	sets.forEach((changes, n) =>
		writeSet(db, `${id}${n + 1}`, { entryId: id, createdAt: at + n, ...changes, at: at + n }, NOW)
	);
	writeEntry(db, id, { finishedAt: at + MIN, at: at + MIN }, NOW, TZ);
}
const change = (id: string, changes: SetChanges) => writeSet(db, id, { ...changes, at: NOW }, NOW);
const lift = (kg: number, reps: number | null, toFailure = false) => ({
	weightG: kg * 1000,
	reps,
	toFailure
});
const of = (exerciseId: string) => readRecords(db).filter((row) => row.exerciseId === exerciseId);

function madeUpLog() {
	log('A', 'bench', T, [lift(60, null, true), lift(55, 9), lift(70, null)]);
	log('B', 'bench', T + 10 * MIN, [lift(60, 8), lift(60, 8), lift(80, 5)]);
	change('B3', { deletedAt: NOW });
	log('C', 'curl', T, [lift(10, 12)], false);
	log('D', 'curl', T + 20 * MIN, [lift(14, 10)], true);
	log('E', 'pushup', T, [{ reps: 12 }, { reps: 15, toFailure: true }, { toFailure: true }]);
	log('F', 'plank', T, [{ durationMs: 90_000 }, { durationMs: 30_000 }, {}]);
	log('G', 'suitcase', T, [{ durationMs: 40_000, weightG: 10_000 }]);
	log('H', 'walk', T, [{ durationMs: 1_800_000, pace: 'easy' }]);
	log('I', 'pushup', T + 30 * MIN, [{ reps: 40 }]);
	writeEntry(db, 'I', { deletedAt: NOW, at: NOW }, NOW, TZ);
	const at = NOW - MIN;
	log('J', 'plank', at - 5 * MIN, []);
	change('J1', { entryId: 'J', startedAt: at, createdAt: at, durationMs: 999_000 });
}

test('the records are the best of the same entries', () => {
	madeUpLog();
	const rows = readRecords(db);
	expect(rows.map(({ exerciseId }) => exerciseId).sort()).toEqual(
		['bench', 'curl', 'curl', 'plank', 'pushup', 'suitcase'].sort()
	);
	const entries = readDays(db, '2026-01-01', '2026-12-31', NOW);
	for (const { exerciseId, barCounted, logType, best } of rows) {
		const own = entries.filter(
			(one) => one.exerciseId === exerciseId && one.barCounted === barCounted
		);
		expect(best).toEqual(
			bestOf(
				logType,
				own.flatMap(({ sets }) => sets)
			)
		);
	}
	expect(of('bench')).toMatchObject([
		{ best: { weightG: 60_000, reps: 8 }, logType: 'weight_reps' }
	]);
});

test('the record follows a correction and a delete', () => {
	log('A', 'bench', T, [lift(50, 5)]);
	log('B', 'bench', T + 10 * MIN, [lift(60, 5), lift(55, 5)]);
	change('B1', { weightG: 52_500 });
	expect(of('bench')).toMatchObject([{ best: { weightG: 55_000 } }]);
	change('B2', { deletedAt: NOW });
	expect(of('bench')).toMatchObject([{ best: { weightG: 52_500 } }]);
	writeEntry(db, 'B', { deletedAt: NOW, at: NOW }, NOW, TZ);
	expect(of('bench')).toMatchObject([{ best: { weightG: 50_000 } }]);
	writeEntry(db, 'A', { deletedAt: NOW, at: NOW }, NOW, TZ);
	expect(readRecords(db)).toEqual([]);
});

test('the best before an entry', () => {
	madeUpLog();
	const before = T + 10 * MIN;
	const best = (exerciseId: string, options: Parameters<typeof readBest>[2]) =>
		readBest(db, exerciseId, options);
	expect(best('bench', { barCounted: true, before })).toMatchObject({
		weightG: 60_000,
		reps: null
	});
	expect(best('bench', { barCounted: true, before: NOW })).toMatchObject({ reps: 8 });
	expect(best('bench', { barCounted: true, before: NOW, exceptId: 'B' })).toMatchObject({
		reps: null
	});
	expect(best('curl', { barCounted: false, before: NOW })).toMatchObject({ weightG: 10_000 });
	expect(best('bench', { barCounted: false, before: NOW })).toBeNull();
	expect(best('ohp', { barCounted: true, before: NOW })).toBeNull();
});

test('carried: the record stands until it is beaten, in the order of the days', () => {
	const carry = (kg: number, s: number) => ({ durationMs: s * 1000, weightG: kg * 1000 });
	// Written last, done first.
	log('B', 'suitcase', T + 10 * MIN, [carry(25, 30), carry(20, 90)]);
	log('A', 'suitcase', T, [carry(20, 60)]);
	const heavy = { weightG: 25_000, reps: null, durationMs: 30_000 };
	expect(of('suitcase')).toMatchObject([{ best: heavy }]);
	const before = (at: number) => readBest(db, 'suitcase', { barCounted: true, before: at });
	expect(before(NOW)).toEqual(heavy);
	expect(before(T + 10 * MIN)).toMatchObject({ weightG: 20_000, durationMs: 60_000 });
	change('A1', { durationMs: 70_000 });
	expect(of('suitcase')).toMatchObject([{ best: { weightG: 20_000, durationMs: 90_000 } }]);
	expect(before(NOW)).toMatchObject({ weightG: 20_000, durationMs: 90_000 });
});

test('the most logged', () => {
	madeUpLog();
	expect(
		readTop(db, '2026-12-25', 3).map(({ exerciseId, entries }) => [exerciseId, entries])
	).toEqual([
		['plank', 2],
		['curl', 2],
		['bench', 2]
	]);
	expect(readTop(db, '2026-12-27', 3)).toEqual([]);
	db.prepare(
		"UPDATE entries SET exercise_id = 'gone', exercise_name = 'Gone' WHERE id = 'H'"
	).run();
	expect(readTop(db, '2026-12-25', 50)).toContainEqual({
		exerciseId: 'gone',
		name: 'Gone',
		entries: 1,
		lastDay: '2026-12-25',
		record: null
	});
	db.prepare(
		"UPDATE entries SET exercise_id = 'gone', exercise_name = 'Gone' WHERE id = 'E'"
	).run();
	expect(of('gone')).toMatchObject([{ best: { reps: 15 } }]);
});

test('the most logged carry their record, weighed as the last time was', () => {
	madeUpLog();
	const record = (exerciseId: string) =>
		readTop(db, '2026-12-25', 50).find((row) => row.exerciseId === exerciseId)?.record;
	expect(record('bench')).toMatchObject({ best: { weightG: 60_000, reps: 8 } });
	expect(record('walk')).toBeNull();
	expect(record('curl')).toMatchObject({ barCounted: true, best: { weightG: 14_000 } });
	log('K', 'curl', T + 40 * MIN, [lift(8, 5)], false);
	expect(record('curl')).toMatchObject({ barCounted: false, best: { weightG: 10_000 } });
});

test('three years answer in under 200 ms', () => {
	seedYears(db, { today: '2026-12-25', tz: TZ });
	const number = (sql: string) => Number(Object.values(db.prepare(sql).get()!)[0]);
	expect(number('SELECT COUNT(*) FROM sets')).toBeGreaterThan(13_000);
	expect(number('SELECT COUNT(DISTINCT exercise_id) FROM entries')).toBe(40);
	const times = Array.from({ length: 5 }, () => {
		const from = performance.now();
		expect(readRecords(db).length).toBeGreaterThan(30);
		expect(readTop(db, '2026-09-26', 10)).toHaveLength(10);
		readBest(db, 'bench', { barCounted: true, before: NOW });
		expect(readLast(db, 'bench', { limit: Number.MAX_SAFE_INTEGER }).length).toBeGreaterThan(300);
		return performance.now() - from;
	});
	expect(times.sort((a, b) => a - b)[2]).toBeLessThan(200);
});
