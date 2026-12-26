import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import {
	applyEntry,
	applySet,
	type EntryChanges,
	type LogEntry,
	type LogSet,
	type SetChanges
} from '../../domain/log.js';
import { MIN, random, T, TZ } from '../../domain/log-fixtures.js';
import {
	readDays,
	readEntry,
	readLast,
	readOpen,
	readRecent,
	settleLog,
	writeEntry,
	writeSet
} from './log.js';
import { getSetting, setSetting } from './settings.js';
import { catalog } from '../library.js';
import { createTestDb } from './testing.js';

const NAME = catalog().get('pushup')!.name;

let db: DatabaseSync;
let close: () => void;
beforeEach(() => ({ db, close } = createTestDb()));
afterEach(() => close());

/** The laptop's clock, for writes and reads. */
let now = T;
beforeEach(() => (now = T + 60 * MIN));

const newEntry = (at: number, extra: EntryChanges = {}) => ({
	exerciseId: 'pushup',
	exerciseName: NAME,
	logType: 'reps' as const,
	load: 'none' as const,
	barCounted: true,
	startedAt: at,
	createdAt: at,
	...extra,
	at
});
const putEntry = (id: string, input: EntryChanges & { at: number }) =>
	writeEntry(db, id, input, now, TZ);
const putSet = (id: string, input: SetChanges & { at: number }) => writeSet(db, id, input, now);
const create = (id: string, at: number, extra: EntryChanges = {}) =>
	putEntry(id, newEntry(at, extra));
const start = (id: string, entryId: string, at: number) =>
	putSet(id, { entryId, startedAt: at, createdAt: at, at });
const stop = (id: string, from: number, at: number) =>
	putSet(id, { stoppedAt: at, durationMs: at - from, reps: 10, at });
/** An entry with one stopped set, as it would have been written then. */
function done(id: string, at: number, extra: EntryChanges = {}) {
	create(id, at, extra);
	start(`${id}1`, id, at);
	stop(`${id}1`, at, at + 1000);
}
const row = (table: 'entries' | 'sets', id: string) =>
	db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)!;
const allRows = () =>
	['entries', 'sets'].map((table) =>
		db
			.prepare(`SELECT * FROM ${table} ORDER BY id`)
			.all()
			.map((r) => ({ ...r, updated_at: 0 }))
	);

describe('writing', () => {
	test('what is stored is what the rules give', () => {
		now = T + 5 * MIN;
		const input = newEntry(T, { note: 'ușor', targetSets: 3, targetLow: 8, targetHigh: 12 });
		const { at, ...changes } = input;
		const expected = applyEntry(null, 'A', changes, at, TZ)!;
		expect(putEntry('A', input)).toEqual({ status: 200, record: expected, changed: true });

		const sets = [0, 1, 2].map((n) => {
			const from = T + n * MIN;
			start(`s${n}`, 'A', from);
			const more = { stoppedAt: from + 9000, durationMs: 9000, toFailure: n === 1, weightG: 0 };
			const written = putSet(`s${n}`, { ...more, reps: n + 8, pace: 'easy', at: from + 9000 });
			const created = { entryId: 'A', startedAt: from, createdAt: from };
			const set = applySet(
				applySet(null, `s${n}`, created, from),
				`s${n}`,
				{ ...more, reps: n + 8, pace: 'easy' },
				from + 9000
			)!;
			expect(written).toEqual({ status: 200, record: set, changed: true });
			return set;
		});
		expect(readEntry(db, 'A', now)).toEqual({ ...expected, sets });
	});

	test('the name, kind and load come from the catalog', () => {
		const lie = { exerciseId: 'goblet', exerciseName: 'X', logType: 'walk', load: 'none' } as const;
		const { record } = create('A', T, lie) as { record: LogEntry };
		expect(record).toMatchObject({ logType: 'weight_reps', load: 'landmine' });
		expect(record.exerciseName).not.toBe('X');
		expect(create('B', T, { exerciseId: 'ghost' })).toEqual({
			status: 400,
			error: 'Exercițiul nu există.'
		});
	});

	test('a set needs its entry, and its required fields', () => {
		expect(start('a', 'A', T)).toEqual({
			status: 409,
			error: 'Exercițiul acestui set nu a ajuns încă.',
			code: 'missing_parent'
		});
		expect(putSet('a', { reps: 5, at: T })).toMatchObject({ status: 400 });
		expect(putEntry('A', { note: 'x', at: T })).toMatchObject({ status: 400 });
		expect(allRows()).toEqual([[], []]);
	});

	test('a stop before the start, or without one, is refused', () => {
		create('A', T);
		start('a', 'A', T);
		expect(putSet('a', { stoppedAt: T - 1, at: T })).toMatchObject({ status: 400 });
		expect(putSet('b', { entryId: 'A', createdAt: T, stoppedAt: T, at: T })).toMatchObject({
			status: 400
		});
		expect(row('sets', 'a').stopped_at).toBeNull();
	});

	test('a deleted entry keeps its late sets to itself', () => {
		create('A', T);
		putEntry('A', { deletedAt: T + 1, at: T + 1 });
		expect(start('a', 'A', T)).toMatchObject({ status: 200, changed: true });
		expect(readEntry(db, 'A', now)).toBeNull();
		expect(readOpen(db, now)).toBeNull();
		expect(readDays(db, '2026-12-25', '2026-12-25', now)).toEqual([]);
	});

	test('a deleted set stays as it was', () => {
		done('A', T);
		const gone = putSet('A1', { deletedAt: T + 5000, at: T + 5000 }) as { record: LogSet };
		expect(gone.record.deletedAt).toBe(T + 5000);
		expect(putSet('A1', { reps: 3, at: T + 6000 })).toEqual({
			status: 200,
			record: gone.record,
			changed: false
		});
	});

	test('repeating a request changes nothing', () => {
		const first = create('A', T);
		expect(create('A', T)).toEqual({ ...first, changed: false });
		start('a', 'A', T);
		const stopped = stop('a', T, T + 9000);
		expect(stopped).toMatchObject({ changed: true });
		expect(stop('a', T, T + 9000)).toEqual({ ...stopped, changed: false });
	});

	test('the time of a change is its own, never later than the laptop', () => {
		create('A', T);
		expect(putEntry('A', { note: 'a', at: T + 5 })).toMatchObject({ record: { updatedAt: T + 5 } });
		expect(putEntry('A', { note: 'b', at: now + 9999 })).toMatchObject({
			record: { updatedAt: now }
		});
	});
});

describe('one running set, one open entry', () => {
	test('a start elsewhere stops the other set, in either order', () => {
		now = T + 3 * MIN;
		const requests = [
			() => create('A', T),
			() => start('a', 'A', T),
			() => create('B', T + MIN),
			() => start('b', 'B', T + MIN)
		];
		requests.forEach((send) => send());
		expect(row('sets', 'a')).toMatchObject({ stopped_at: T + MIN, duration_ms: MIN });
		expect(row('entries', 'A').finished_at).toBe(T + MIN);
		expect(readOpen(db, now)?.id).toBe('B');
		const rows = allRows();
		close();
		({ db, close } = createTestDb());
		[2, 3, 0, 1].forEach((index) => requests[index]());
		expect(allRows()).toEqual(rows);

		// The real stop arrives late, and wins.
		expect(stop('a', T, T + 30_000)).toMatchObject({
			record: { stoppedAt: T + 30_000, durationMs: 30_000, reps: 10 }
		});
	});

	test('a set left running is stopped also by one that has ended', () => {
		now = T + 3 * MIN;
		create('B', T + MIN);
		start('b', 'B', T + MIN);
		stop('b', T + MIN, T + 2 * MIN);
		putEntry('B', { finishedAt: T + 2 * MIN, at: T + 2 * MIN });
		create('A', T);
		expect(start('a', 'A', T)).toMatchObject({ record: { stoppedAt: T + MIN } });
	});

	test('an hour offline', () => {
		create('Z', T + 50 * MIN);
		start('z', 'Z', T + 50 * MIN);
		const other = [row('entries', 'Z'), row('sets', 'z')];
		create('A', T);
		// As the queue sends them: what happened to one set while offline is one request.
		for (const [id, from] of [
			['a', T],
			['b', T + 4 * MIN]
		] as const) {
			const end = { stoppedAt: from + MIN, durationMs: MIN, reps: 10 };
			putSet(id, { entryId: 'A', startedAt: from, createdAt: from, ...end, at: from + MIN });
		}
		expect(row('entries', 'A').finished_at).toBe(T + 5 * MIN);
		// One whose start and stop come apart keeps its own times too.
		start('c', 'A', T + 6 * MIN);
		stop('c', T + 6 * MIN, T + 7 * MIN);
		expect(row('sets', 'c')).toMatchObject({ stopped_at: T + 7 * MIN, duration_ms: MIN });
		expect(readOpen(db, now)?.id).toBe('Z');
		expect([row('entries', 'Z'), row('sets', 'z')]).toEqual(other);
	});

	test('an hour offline, and nothing else open', () => {
		create('A', T);
		start('a', 'A', T);
		stop('a', T, T + 5 * MIN);
		expect(readOpen(db, now)).toBeNull();
		expect(row('entries', 'A').finished_at).toBe(T + 5 * MIN);
	});

	test('an hour offline and still training, with reads in between', () => {
		const run = (read: () => void) => {
			const first = create('A', T) as { record: LogEntry };
			expect(first.record.finishedAt).toBe(T);
			read();
			start('a', 'A', T);
			read();
			stop('a', T, T + MIN);
			read();
			start('b', 'A', T + 4 * MIN);
			read();
			stop('b', T + 4 * MIN, T + 5 * MIN);
			read();
			start('c', 'A', T + 59 * MIN);
			expect(row('entries', 'A').finished_at).toBeNull();
			expect(readOpen(db, now)?.sets.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
			return allRows();
		};
		const quiet = run(() => {});
		close();
		({ db, close } = createTestDb());
		expect(run(() => readOpen(db, now))).toEqual(quiet);
	});

	test.each([true, false])('read before the queue arrives, still training: %s', (training) => {
		now = T + 2 * MIN;
		create('A', T);
		start('a', 'A', T);
		stop('a', T, T + MIN);
		expect(readOpen(db, T + 30 * MIN)).toBeNull();
		expect(row('entries', 'A').finished_at).toBe(T + MIN);
		now = T + 60 * MIN;
		start('b', 'A', T + 3 * MIN);
		stop('b', T + 3 * MIN, T + 4 * MIN);
		if (training) start('c', 'A', T + 59 * MIN);
		expect(readOpen(db, now)?.sets.length ?? null).toBe(training ? 3 : null);
		expect(row('entries', 'A').finished_at).toBe(training ? null : T + 4 * MIN);
	});

	test('an entry ends 10 minutes after its last stop, also in the table', () => {
		now = T + 1000;
		done('A', T);
		const last = T + 1000;
		expect(readOpen(db, last + 10 * MIN - 1000)?.id).toBe('A');
		expect(row('entries', 'A').finished_at).toBeNull();
		expect(readOpen(db, last + 10 * MIN)).toBeNull();
		expect(row('entries', 'A').finished_at).toBe(last);
		expect(settleLog(db, last + 11 * MIN)).toBe(false);
	});
});

test('the table knows who ended an entry', () => {
	done('A', T);
	done('B', T + 5 * MIN);
	now = T + 6 * MIN;
	putEntry('B', { finishedAt: now, at: now });
	expect(readEntry(db, 'A', now)).toMatchObject({ closedByHand: false });
	expect(readEntry(db, 'A', now)!.finishedAt).not.toBeNull();
	expect(readEntry(db, 'B', now)).toMatchObject({ finishedAt: now, closedByHand: true });
	start('B2', 'B', now + MIN);
	now += MIN;
	expect(readEntry(db, 'B', now)).toMatchObject({ finishedAt: null, closedByHand: false });
});

describe('reading', () => {
	test('last time: the same exercise and bar, earlier, with a set', () => {
		done('old', T - 90 * MIN);
		done('unweighed', T - 60 * MIN, { barCounted: false });
		done('before', T - 30 * MIN);
		create('empty', T - 20 * MIN);
		done('dropped', T - 15 * MIN);
		putSet('dropped1', { deletedAt: T, at: T });
		done('other', T - 10 * MIN, { exerciseId: 'goblet' });
		done('self', T);
		done('later', T + 5 * MIN);
		const last = (options: object) =>
			readLast(db, 'pushup', { limit: 9, ...options }).map(({ id }) => id);
		const before = { before: T, exceptId: 'self' };
		expect(last({ ...before, barCounted: true })).toEqual(['before', 'old']);
		expect(last({ ...before, barCounted: false })).toEqual(['unweighed']);
		expect(last(before)).toEqual(['before', 'unweighed', 'old']);
		expect(last({ exceptId: 'self', limit: 1 })).toEqual(['later']);
		expect(readLast(db, 'pushup', { limit: 1 })[0].sets).toHaveLength(1);
	});

	test('recent: different exercises that still exist', () => {
		const order = ['plank', 'pushup', 'goblet', 'squat', 'bench', 'pushup'];
		order.forEach((exerciseId, n) => done(`e${n}`, T + n * MIN, { exerciseId }));
		done('gone', T + 9 * MIN);
		db.exec("UPDATE entries SET exercise_id = 'ghost' WHERE id = 'gone'");
		const recent = readRecent(db, 4);
		expect(recent.map(({ exerciseId }) => exerciseId)).toEqual([
			'pushup',
			'bench',
			'squat',
			'goblet'
		]);
		expect(recent[0].name).toBe(NAME);
	});

	test('an exercise that left the catalog keeps its entries', () => {
		done('A', T);
		db.exec("UPDATE entries SET exercise_id = 'ghost' WHERE id = 'A'");
		expect(readEntry(db, 'A', now)?.exerciseId).toBe('ghost');
		expect(readDays(db, '2026-12-25', '2026-12-25', now)).toHaveLength(1);
		expect(putEntry('A', { note: 'bine', at: now })).toMatchObject({
			status: 200,
			record: { note: 'bine', exerciseId: 'ghost' }
		});
	});

	test('days: from and to are both in, by start', () => {
		const day = 24 * 60 * MIN;
		now = T + 5 * day;
		done('c', T + day);
		done('b', T + MIN);
		done('a', T);
		done('d', T + 2 * day);
		create('empty', T);
		expect(readDays(db, '2026-12-25', '2026-12-26', now).map(({ id }) => id)).toEqual([
			'a',
			'b',
			'c'
		]);
	});
});

test('settings are JSON, with a fallback', () => {
	expect(getSetting(db, 'restSound', true)).toBe(true);
	setSetting(db, 'restSound', false);
	setSetting(db, 'restSound', false);
	expect(getSetting(db, 'restSound', true)).toBe(false);
});

/** Two devices that train at the same time, each sending its own requests in order. */
test('no set is lost, whatever the order, the repeats and the reads', () => {
	for (let seed = 1; seed <= 150; seed++) {
		const r = random(seed);
		const { db: own, close: closeOwn } = createTestDb();
		const wanted = new Map<string, Partial<LogSet>>();
		const devices = [0, 1].map((device) => {
			const sends: (() => { status: number })[] = [];
			let at = T + r.int(0, 300) * 1000;
			for (let e = 0; e < r.int(1, 3); e++) {
				const entryId = `D${device}E${e}`;
				const from = at;
				sends.push(() => writeEntry(own, entryId, newEntry(from), now, TZ));
				for (let s = 0; s < r.int(1, 3); s++) {
					const id = `${entryId}S${s}`;
					const startedAt = at;
					const created = { entryId, startedAt, createdAt: startedAt };
					sends.push(() => writeSet(own, id, { ...created, at: startedAt }, now));
					wanted.set(id, created);
					at += r.int(1, 90) * 1000;
					if (r.chance(0.15)) continue;
					const stoppedAt = at;
					const end = { stoppedAt, durationMs: stoppedAt - startedAt, reps: r.int(1, 40) };
					sends.push(() => writeSet(own, id, { ...end, at: stoppedAt }, now));
					wanted.set(id, { ...created, ...end });
					at += r.int(1, 900) * 1000;
				}
			}
			return sends;
		});
		const queues = devices.map((sends) => [...sends]);
		while (queues.some((queue) => queue.length)) {
			const queue = r.pick(queues.filter((q) => q.length));
			expect(queue[0]().status).toBe(200);
			// The answer may be lost: then the same request comes again.
			if (r.chance(0.75)) queue.shift();
			if (r.chance(0.3)) readOpen(own, now);
		}
		const stored = readDays(own, '2026-12-25', '2026-12-25', now);
		const sets = stored.flatMap((e) => e.sets);
		expect(sets.map(({ id }) => id).sort(), `seed ${seed}`).toEqual([...wanted.keys()].sort());
		for (const set of sets) expect(set, `seed ${seed}`).toMatchObject(wanted.get(set.id)!);
		expect(sets.filter((s) => s.stoppedAt === null).length).toBeLessThan(2);
		expect(stored.filter((e) => e.finishedAt === null).length).toBeLessThan(2);
		expect(settleLog(own, now)).toBe(false);
		closeOwn();
	}
}, 60_000);
