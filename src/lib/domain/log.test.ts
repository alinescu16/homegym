import { describe, expect, test } from 'vitest';
import {
	applyEntry,
	applyFixes,
	applySet,
	AUTO_FINISH_MS,
	correctDuration,
	isStale,
	lastActivity,
	liveSets,
	openEntry,
	restAfter,
	settle,
	type EntryChanges,
	type EntryWithSets,
	type SetChanges
} from './log.js';
import {
	entry,
	MIN,
	random,
	running,
	set,
	T,
	TZ,
	unclocked,
	withoutSets,
	type Random
} from './log-fixtures.js';

const NEW_ENTRY = {
	exerciseId: 'pushup',
	exerciseName: 'Push-up',
	logType: 'reps',
	load: 'none',
	startedAt: T,
	createdAt: T,
	barCounted: true
} satisfies EntryChanges;
const NEW_SET = { entryId: 'A', createdAt: T } satisfies SetChanges;

describe('changes', () => {
	test('a new record needs its required fields and gets the defaults', () => {
		expect(applyEntry(null, 'A', NEW_ENTRY, T + 5, TZ)).toEqual({
			...withoutSets(entry()),
			updatedAt: T + 5
		});
		for (const field of Object.keys(NEW_ENTRY)) {
			expect(applyEntry(null, 'A', { ...NEW_ENTRY, [field]: undefined }, T, TZ), field).toBeNull();
		}
		expect(applySet(null, 'a', NEW_SET, T + 5)).toEqual({
			...unclocked({ reps: null }),
			updatedAt: T + 5
		});
		for (const field of Object.keys(NEW_SET)) {
			expect(applySet(null, 'a', { ...NEW_SET, [field]: undefined }, T), field).toBeNull();
		}
	});

	test('the day follows the start, not the end', () => {
		const startedAt = Date.UTC(2026, 11, 25, 21, 55);
		const late = applyEntry(null, 'A', { ...NEW_ENTRY, startedAt }, startedAt, TZ)!;
		expect(late.day).toBe('2026-12-25');
		const finishedAt = Date.UTC(2026, 11, 25, 22, 20);
		expect(applyEntry(late, 'A', { finishedAt }, finishedAt, TZ)!.day).toBe('2026-12-25');
		const moved = { startedAt: Date.UTC(2026, 11, 25, 22, 5) };
		expect(applyEntry(late, 'A', moved, finishedAt, TZ)!.day).toBe('2026-12-26');
	});

	test('updatedAt grows with a change and stays without one', () => {
		const stored = withoutSets(entry({ updatedAt: T + 100 }));
		const early = applyEntry(stored, 'A', { note: 'bine' }, T, TZ)!;
		expect(early.updatedAt).toBe(T + 101);
		expect(applyEntry(stored, 'A', { note: 'bine' }, T + 500, TZ)!.updatedAt).toBe(T + 500);
		expect(applyEntry(early, 'A', { note: 'bine' }, T + 900, TZ)).toEqual(early);
		const a = set({ updatedAt: T });
		const b = applySet(a, 'a', { reps: 12 }, T)!;
		expect(b).toEqual({ ...a, reps: 12, updatedAt: T + 1 });
		expect(applySet(b, 'a', { reps: 12 }, T + 900)).toEqual(b);
	});

	test('what is fixed at creation is ignored later', () => {
		const stored = withoutSets(entry());
		const other = {
			createdAt: 1,
			exerciseId: 'x',
			exerciseName: 'X',
			logType: 'walk',
			load: 'barbell',
			barCounted: false
		} satisfies EntryChanges;
		expect(applyEntry(stored, 'A', other, T + 9, TZ)).toEqual(stored);
		const a = set();
		expect(applySet(a, 'a', { entryId: 'B', createdAt: 1, startedAt: 1 }, T + 9)).toEqual(a);
	});

	test('a deleted record takes nothing more', () => {
		const gone = withoutSets(entry({ deletedAt: T }));
		expect(applyEntry(gone, 'A', { note: 'x', finishedAt: T }, T + 9, TZ)).toEqual(gone);
		const a = set({ deletedAt: T });
		expect(applySet(a, 'a', { reps: 1 }, T + 9)).toEqual(a);
	});

	test('changes merged into one give the fields of the changes in turn', () => {
		const r = random(1);
		const part = (): SetChanges => ({
			...(r.chance(0.5) && { reps: r.int(1, 40), toFailure: r.chance(0.5) }),
			...(r.chance(0.5) && { weightG: r.int(0, 9) * 1000 }),
			...(r.chance(0.5) && { stoppedAt: T + r.int(1, 9) * 1000, durationMs: 5000 }),
			...(r.chance(0.3) && { pace: r.pick(['easy', 'brisk'] as const) })
		});
		for (let i = 0; i < 300; i++) {
			const stored = r.chance(0.5) ? running() : null;
			const [a, b] = [stored ? part() : { ...NEW_SET, startedAt: T, ...part() }, part()];
			const inTurn = applySet(applySet(stored, 'a', a, T), 'a', b, T)!;
			const merged = applySet(stored, 'a', { ...a, ...b }, T)!;
			expect({ ...merged, updatedAt: 0 }).toEqual({ ...inTurn, updatedAt: 0 });
		}
	});

	test('a corrected duration moves the stop, never past now', () => {
		const clocked = set();
		expect(correctDuration(clocked, 60_000, T + 5 * MIN)).toEqual({
			durationMs: 60_000,
			stoppedAt: T + 60_000
		});
		expect(correctDuration(clocked, 9 * MIN, T + 5 * MIN)).toEqual({
			durationMs: 9 * MIN,
			stoppedAt: T + 5 * MIN
		});
		expect(correctDuration(unclocked(), 60_000, T)).toEqual({ durationMs: 60_000 });
	});
});

test('live sets are ordered by creation, then id', () => {
	const sets = [
		set({ id: 'c', createdAt: 2 }),
		set({ id: 'x', createdAt: 0, deletedAt: 5 }),
		set({ id: 'b', createdAt: 1 }),
		set({ id: 'a', createdAt: 2 })
	];
	expect(liveSets(sets).map(({ id }) => id)).toEqual(['b', 'a', 'c']);
});

test('rest is the time until the next start', () => {
	const first = set({ stoppedAt: T + 40_000 });
	const second = set({ id: 'b', startedAt: T + 152_000 });
	expect(restAfter([first, second], 0)).toBe(112_000);
	expect(restAfter([first, second], 1)).toBeNull();
	expect(restAfter([unclocked(), second], 0)).toBeNull();
	expect(restAfter([first, unclocked()], 0)).toBeNull();
	expect(restAfter([first, set({ startedAt: T + 1000 })], 0)).toBeNull();
});

test('a set is stale after 30 minutes, or 4 hours', () => {
	const a = running();
	expect(isStale(a, false, T + 30 * MIN)).toBe(false);
	expect(isStale(a, false, T + 30 * MIN + 1)).toBe(true);
	expect(isStale(a, true, T + 240 * MIN)).toBe(false);
	expect(isStale(a, true, T + 240 * MIN + 1)).toBe(true);
	expect(isStale(set(), false, T + 999 * MIN)).toBe(false);
});

const finish = (id: string, finishedAt: number | null) => ({
	kind: 'entry',
	id,
	changes: { finishedAt }
});
const stop = (id: string, stoppedAt: number, durationMs: number) => ({
	kind: 'set',
	id,
	changes: { stoppedAt, durationMs }
});

describe('settling', () => {
	test('the older running set stops where the next one starts', () => {
		const A = entry({ sets: [running()] });
		const B = entry({
			id: 'B',
			startedAt: T + 100_000,
			sets: [running({ id: 'b', startedAt: T + 100_000 })]
		});
		expect(settle([A, B], T + 150_000)).toEqual([
			stop('a', T + 100_000, 100_000),
			finish('A', T + 100_000)
		]);
		expect(settle([B, A], T + 150_000)).toEqual(settle([A, B], T + 150_000));
	});

	test('of three running, each stops at the start of the next', () => {
		const three = entry({
			sets: [
				running({ id: 'c', startedAt: T + 3000 }),
				running({ id: 'a', startedAt: T }),
				running({ id: 'b', startedAt: T + 1000 })
			]
		});
		expect(settle([three], T + 5000)).toEqual([
			stop('a', T + 1000, 1000),
			stop('b', T + 3000, 2000)
		]);
	});

	test('of two resting entries the one active last stays', () => {
		const A = entry({ sets: [set()] });
		const B = entry({ id: 'B', sets: [set({ id: 'b', startedAt: T + MIN })] });
		expect(settle([A, B], T + 3 * MIN)).toEqual([finish('A', T + 40_000)]);
		expect(settle([B, A], T + 3 * MIN)).toEqual([finish('A', T + 40_000)]);
		const C = entry({ id: 'C', createdAt: T + 1, sets: [set({ id: 'c' })] });
		expect(settle([C, A], T + MIN)).toEqual([finish('A', T + 40_000)]);
	});

	test('a running entry stays, even against later activity', () => {
		const A = entry({ sets: [running({ startedAt: T + MIN })] });
		const B = entry({ id: 'B', sets: [set({ id: 'b', updatedAt: T + 2 * MIN })] });
		expect(settle([A, B], T + 3 * MIN)).toEqual([finish('B', T + 2 * MIN)]);
	});

	test('a set left running stops at a later start, also when that set has ended', () => {
		const two = entry({ sets: [running(), set({ id: 'b', startedAt: T + MIN })] });
		expect(settle([two], T + 3 * MIN)).toEqual([stop('a', T + MIN, MIN)]);
	});

	test('it finishes by itself 10 minutes after the last activity', () => {
		const last = T + 40_000;
		expect(settle([entry({ sets: [set()] })], last + AUTO_FINISH_MS - 1000)).toEqual([]);
		expect(settle([entry({ sets: [set()] })], last + AUTO_FINISH_MS)).toEqual([finish('A', last)]);
		const corrected = entry({ sets: [set({ updatedAt: last + MIN })] });
		expect(settle([corrected], last + AUTO_FINISH_MS)).toEqual([]);
		expect(settle([corrected], last + 60 * MIN)).toEqual([finish('A', last + MIN)]);
		const written = entry({ sets: [unclocked({ updatedAt: T + 7 })] });
		expect(settle([written], T + 60 * MIN)).toEqual([finish('A', T + 7)]);
		expect(settle([entry({ sets: [running()] })], T + 300 * MIN)).toEqual([]);
		expect(settle([entry({ updatedAt: T + 3 })], T + 3 + AUTO_FINISH_MS)).toEqual([
			finish('A', T + 3)
		]);
	});

	test('a set begun after the end opens the entry again', () => {
		const later = (extra: object) =>
			entry({
				finishedAt: T + MIN,
				sets: [set(), set({ id: 'b', startedAt: T + 3 * MIN, ...extra })]
			});
		expect(settle([later({ stoppedAt: null })], T + 4 * MIN)).toEqual([finish('A', null)]);
		const stopped = later({ stoppedAt: T + 4 * MIN });
		expect(settle([stopped], T + 6 * MIN)).toEqual([finish('A', null)]);
		expect(settle([stopped], T + 14 * MIN)).toEqual([finish('A', T + 4 * MIN)]);
		const same = entry({ finishedAt: T, sets: [running()] });
		expect(settle([same], T + 5)).toEqual([finish('A', null)]);
		const other = entry({ id: 'B', sets: [running({ id: 'x', startedAt: T + 5 * MIN })] });
		expect(settle([stopped, other], T + 6 * MIN)).toEqual([finish('A', T + 4 * MIN)]);
	});

	test('it is known whether the user ended it, until it goes on', () => {
		const at = T + 5 * MIN;
		const open = entry({ sets: [set()] });
		const { sets, ...record } = open;
		expect(record.closedByHand).toBe(false);
		const closed = applyEntry(record, 'A', { finishedAt: at }, at, TZ)!;
		expect(closed).toMatchObject({ finishedAt: at, closedByHand: true });
		// Also when it had just ended by itself at the same moment.
		const ended = { ...record, finishedAt: at };
		expect(applyEntry(ended, 'A', { finishedAt: at }, at, TZ)!.closedByHand).toBe(true);
		expect(applyEntry(ended, 'A', { note: 'x' }, at, TZ)!.closedByHand).toBe(false);

		const late = T + 20 * MIN;
		const [itself] = applyFixes([open], settle([open], late));
		expect(itself).toMatchObject({ finishedAt: T + 40_000, closedByHand: false });
		const more = { ...closed, sets: [...sets, set({ id: 'b', startedAt: at + MIN })] };
		for (const now of [at + 2 * MIN, at + 60 * MIN]) {
			const [again] = applyFixes([more], settle([more], now));
			expect(again.closedByHand).toBe(false);
		}
	});

	test('a finished entry stays so for a set from before its end', () => {
		for (const late of [
			unclocked({ id: 'b' }),
			set({ id: 'b', startedAt: T + 30_000, stoppedAt: T + 5 * MIN }),
			running({ id: 'b', startedAt: T + 30_000 })
		]) {
			expect(settle([entry({ finishedAt: T + MIN, sets: [set(), late] })], T + 6 * MIN)).toEqual(
				[]
			);
		}
	});
});

test('fixes are applied to copies, and updatedAt grows by one', () => {
	const A = entry({ sets: [running(), set({ id: 'z', createdAt: T + 9 })] });
	const before = structuredClone(A);
	const [fixed] = applyFixes(
		[A],
		[
			{ kind: 'set', id: 'a', changes: { stoppedAt: T + 5, durationMs: 5 } },
			{ kind: 'entry', id: 'A', changes: { finishedAt: T + 5 } }
		]
	);
	expect(fixed).toEqual({
		...before,
		finishedAt: T + 5,
		updatedAt: T + 1,
		sets: [{ ...before.sets[0], stoppedAt: T + 5, durationMs: 5, updatedAt: T + 1 }, before.sets[1]]
	});
	expect(A).toEqual(before);
});

test('the open entry runs, or rests with a live set', () => {
	const resting = entry({ sets: [set({ startedAt: T + MIN })] });
	const active = entry({ id: 'B', sets: [running({ id: 'b' })] });
	expect(openEntry([resting, active])?.id).toBe('B');
	expect(openEntry([resting])?.id).toBe('A');
	expect(openEntry([entry()])).toBeNull();
	expect(openEntry([entry({ finishedAt: T + MIN, sets: [set()] })])).toBeNull();
});

/** Entries as they could be stored after any requests, in any order. */
function anyEntries(r: Random): EntryWithSets[] {
	return Array.from({ length: r.int(1, 4) }, (_, e) => {
		const startedAt = T + r.int(0, 20) * MIN;
		const sets = Array.from({ length: r.int(0, 4) }, (_, s) => {
			const from = startedAt + r.int(0, 15) * MIN;
			const fields = { id: `${e}${s}`, createdAt: from, startedAt: from };
			if (r.chance(0.2)) return unclocked({ ...fields, updatedAt: from + r.int(0, 3) * MIN });
			if (r.chance(0.3)) return running(fields);
			const stoppedAt = from + r.int(0, 3) * MIN;
			return set({ ...fields, stoppedAt, updatedAt: stoppedAt + r.int(0, 2) * MIN });
		});
		return entry({
			id: `E${e}`,
			startedAt,
			finishedAt: r.chance(0.4) ? startedAt + r.int(0, 20) * MIN : null,
			sets
		});
	});
}

test('settling: any order gives the same, once is enough, and no set is lost', () => {
	for (let seed = 1; seed <= 2000; seed++) {
		const r = random(seed);
		const entries = anyEntries(r);
		const now = T + r.int(20, 60) * MIN;
		const fixes = settle(entries, now);
		const mixed = r.shuffle(entries).map((e) => ({ ...e, sets: r.shuffle(e.sets) }));
		expect(settle(mixed, now), `seed ${seed}`).toEqual(fixes);

		const settled = applyFixes(entries, fixes);
		expect(settle(settled, now), `seed ${seed}`).toEqual([]);
		const sets = settled.flatMap((e) => e.sets);
		expect(sets.filter((s) => s.startedAt !== null && s.stoppedAt === null).length).toBeLessThan(2);
		expect(settled.filter((e) => e.finishedAt === null).length).toBeLessThan(2);
		for (const before of entries.flatMap((e) => e.sets)) {
			const after = sets.find(({ id }) => id === before.id)!;
			const wasRunning = before.startedAt !== null && before.stoppedAt === null;
			if (!wasRunning) expect(after, `seed ${seed}`).toEqual(before);
			else expect(after).toMatchObject({ startedAt: before.startedAt, reps: before.reps });
		}
		for (const e of settled) {
			if (e.finishedAt !== null && !entries.find((x) => x.id === e.id)!.finishedAt) {
				expect(e.finishedAt).toBe(
					lastActivity(e.sets.length ? e : entries.find((x) => x.id === e.id)!)
				);
			}
		}
	}
});
