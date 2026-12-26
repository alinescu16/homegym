import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { EntryChanges, SetChanges } from '../domain/log.js';
import { MIN, T, TZ } from '../domain/log-fixtures.js';
import { LOADS } from '../domain/plates.js';
import { DEFAULT_LIMITS } from '../domain/rules.js';
import { setPlate } from './db/equipment.js';
import { writeEntry, writeSet } from './db/log.js';
import { setSetting } from './db/settings.js';
import { createTestDb } from './db/testing.js';
import { catalog } from './library.js';
import {
	getLimits,
	lastSetAt,
	logRules,
	quietGrowth,
	suggestions,
	weightsByLoad
} from './rules.js';

const DAY = 24 * 60 * MIN;
const today = '2026-12-25';

let db: DatabaseSync;
let close: () => void;
beforeEach(() => ({ db, close } = createTestDb()));
afterEach(() => close());

/** A finished entry with sets of 40 s, a minute apart. */
function done(
	exerciseId: string,
	at: number,
	sets: Partial<SetChanges>[],
	more: EntryChanges = {}
): string {
	const id = randomUUID();
	const { name, logType, load } = catalog().get(exerciseId)!;
	const base = { exerciseId, exerciseName: name, logType, load, barCounted: true };
	writeEntry(db, id, { ...base, startedAt: at, createdAt: at, ...more, at }, T, TZ);
	for (const [index, fields] of sets.entries()) {
		const startedAt = at + index * MIN;
		const own = { entryId: id, startedAt, createdAt: startedAt };
		const setId = randomUUID();
		writeSet(db, setId, { ...own, at: startedAt }, T);
		const stop = { stoppedAt: startedAt + 40_000, durationMs: 40_000, reps: 8, ...fields };
		writeSet(db, setId, { ...stop, at: startedAt + 40_000 }, T);
	}
	return id;
}
const kg = (weightG: number) => ({ weightG: weightG * 1000 });

test('the stored limits go over the first ones', () => {
	expect(getLimits(db)).toEqual(DEFAULT_LIMITS);
	setSetting(db, 'limits', { dayMax: 12 });
	expect(getLimits(db)).toEqual({ ...DEFAULT_LIMITS, dayMax: 12 });
});

describe('the days before today', () => {
	test('of an empty log', () => {
		expect(logRules(db, today, T)).toEqual({
			limits: DEFAULT_LIMITS,
			firstDay: null,
			quietWeek: null,
			before: []
		});
		quietGrowth(db, today);
		expect(logRules(db, today, T).quietWeek).toBe('2026-12-21');
	});

	test('nine weeks of them, those with sets', () => {
		done('pushup', T - 80 * DAY, [{}]);
		done('pushup', T - 63 * DAY, [{}]);
		done('pushup', T - 62 * DAY, [{}, {}]);
		done('pushup', T - DAY - 60 * MIN, [{}]);
		done('pushup', T - DAY, [{}]);
		done('plank', T - DAY + 60 * MIN, [{}]);
		done('plank', T - 2 * DAY, []);
		done('pushup', T - 60 * MIN, [{}]);
		done('pushup', T - 50 * DAY, [{}], { deletedAt: T });
		expect(logRules(db, today, T)).toMatchObject({
			firstDay: '2026-10-06',
			before: [
				{ day: '2026-10-24', counts: [{ exerciseId: 'pushup', sets: 2 }] },
				{
					day: '2026-12-24',
					counts: [
						{ exerciseId: 'pushup', sets: 2 },
						{ exerciseId: 'plank', sets: 1 }
					]
				}
			]
		});
	});
});

test('the weights are worked out once, until the discs change', () => {
	const first = weightsByLoad(db);
	expect(weightsByLoad(db)).toBe(first);
	expect(first.barbell[0].weightG).toBe(15_000);
	expect(first.none).toEqual([]);
	expect(Object.keys(first)).toHaveLength(LOADS.length);
	setPlate(db, { weightG: 1250, count: 2 });
	const second = weightsByLoad(db);
	expect(second).not.toBe(first);
	expect(second.barbell[1].weightG).toBe(17_500);
});

describe('what to do next', () => {
	const of = (id: string, before?: { startedAt: number; exceptId: string }) =>
		suggestions(db, [catalog().get(id)!], T, before).get(id);

	test('the lightest for one never done, and nothing without weight and reps', () => {
		expect(of('bench')).toMatchObject({ weightG: 15_000, targetReps: 5 });
		expect(of('dbbench')).toMatchObject({ weightG: 5000, targetReps: 10 });
		expect(of('pushup')).toBeUndefined();
		expect(of('suitcase')).toBeUndefined();
	});

	test('from the last time, but not from this one', () => {
		done('bench', T - 3 * DAY, [kg(60), kg(60)]);
		const startedAt = T - 10 * MIN;
		const id = done('bench', startedAt, [kg(100)]);
		expect(of('bench')).toMatchObject({ weightG: 105_000 });
		expect(of('bench', { startedAt, exceptId: id })).toMatchObject({ weightG: 65_000 });
	});

	test('only from times with the same bar mark', () => {
		done('bench', T - 3 * DAY, [kg(60)]);
		done('bench', T - 2 * DAY, [kg(100)], { barCounted: false });
		expect(of('bench')).toMatchObject({ weightG: 65_000 });
	});
});

test('when the last set ended', () => {
	expect(lastSetAt(db, T)).toBeNull();
	done('plank', T - 90 * MIN, [{}]);
	const id = done('pushup', T - 20 * MIN, [{}]);
	expect(lastSetAt(db, T)).toBe(T - 20 * MIN + 40_000);
	expect(lastSetAt(db, T, id)).toBe(T - 90 * MIN + 40_000);
	const at = T - 5 * MIN;
	writeSet(db, randomUUID(), { entryId: id, createdAt: at, reps: 5, at }, T);
	expect(lastSetAt(db, T)).toBe(at);
	writeEntry(db, id, { deletedAt: T, at: T }, T, TZ);
	expect(lastSetAt(db, T)).toBe(T - 90 * MIN + 40_000);
});
