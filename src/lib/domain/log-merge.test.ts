import { expect, test } from 'vitest';
import {
	applyEntry,
	applyFixes,
	applySet,
	openEntry,
	settle,
	type EntryChanges,
	type EntryWithSets,
	type LogEntry,
	type LogSet
} from './log.js';
import { mergeLog, type LocalLog, type QueueItem } from './log-merge.js';
import {
	entry,
	MIN,
	random,
	running,
	set,
	T,
	TZ,
	withoutSets,
	type Random
} from './log-fixtures.js';

const local = (part: Partial<LocalLog> = {}): LocalLog => ({
	answers: { entries: [], sets: [] },
	queue: [],
	hidden: [],
	...part
});
let key = 0;
type Change =
	| Omit<Extract<QueueItem, { kind: 'entry' }>, 'key'>
	| Omit<Extract<QueueItem, { kind: 'set' }>, 'key'>;
const queued = (change: Change): QueueItem => ({ key: String(key++), ...change });
const newEntry = (id: string, at: number, extra: EntryChanges = {}): QueueItem =>
	queued({
		kind: 'entry',
		id,
		at,
		changes: {
			exerciseId: 'pushup',
			exerciseName: 'Push-up',
			logType: 'reps',
			load: 'none',
			barCounted: true,
			startedAt: at,
			createdAt: at,
			...extra
		}
	});
const start = (id: string, entryId: string, at: number): QueueItem =>
	queued({ kind: 'set', id, at, changes: { entryId, startedAt: at, createdAt: at } });
const stop = (id: string, from: number, at: number): QueueItem =>
	queued({
		kind: 'set',
		id,
		at,
		changes: { stoppedAt: at, durationMs: at - from, reps: 10, toFailure: false }
	});
const ids = (entries: EntryWithSets[]) => entries.map((e) => [e.id, e.sets.map((s) => s.id)]);

test('offline from the first tap', () => {
	const queue = [
		newEntry('A', T),
		start('a', 'A', T),
		stop('a', T, T + 40_000),
		start('b', 'A', T + MIN)
	];
	const merged = mergeLog([], local({ queue }), T + 2 * MIN, TZ);
	expect(merged).toHaveLength(1);
	expect(merged[0]).toMatchObject({ id: 'A', day: '2026-12-25', finishedAt: null });
	expect(merged[0].sets).toMatchObject([
		{ id: 'a', stoppedAt: T + 40_000, reps: 10 },
		{ id: 'b', stoppedAt: null }
	]);
});

test('a queued set opens an entry the server has finished', () => {
	const base = [entry({ finishedAt: T + 40_000, sets: [set()] })];
	const queue = [start('b', 'A', T + 12 * MIN)];
	const merged = mergeLog(base, local({ queue }), T + 13 * MIN, TZ);
	expect(merged).toMatchObject([{ id: 'A', finishedAt: null }]);
	expect(openEntry(merged)?.sets.map((s) => s.id)).toEqual(['a', 'b']);
});

test('two copies of an entry are joined record by record', () => {
	const one = entry({ updatedAt: T + 9, note: 'nou', sets: [set({ reps: 8 })] });
	const two = entry({
		updatedAt: T + 1,
		sets: [set({ reps: 12, updatedAt: T + MIN }), set({ id: 'b', startedAt: T + MIN })]
	});
	const joined = mergeLog([one, two], local(), T + 2 * MIN, TZ);
	expect(joined).toHaveLength(1);
	expect(joined[0].note).toBe('nou');
	expect(joined[0].sets).toMatchObject([
		{ id: 'a', reps: 12 },
		{ id: 'b', reps: 10 }
	]);
	expect(mergeLog([two, one], local(), T + 2 * MIN, TZ)).toEqual(joined);
});

test('an answer counts only when it is newer', () => {
	const base = [entry({ sets: [set({ updatedAt: T + 50_000 })] })];
	const reps = (updatedAt: number) =>
		mergeLog(
			base,
			local({ answers: { entries: [], sets: [set({ reps: 5, updatedAt })] } }),
			T + MIN,
			TZ
		)[0].sets[0].reps;
	expect([reps(T + 49_999), reps(T + 50_000), reps(T + 50_001)]).toEqual([10, 10, 5]);
	const gone = set({ updatedAt: T + 50_001, deletedAt: T + 50_001 });
	const answers = { entries: [], sets: [gone] };
	expect(mergeLog(base, local({ answers }), T + MIN, TZ)[0].sets).toEqual([]);
});

test('a queued change shows over everything, and one to nothing is skipped', () => {
	const base = [entry({ sets: [set()] })];
	const answers = { entries: [], sets: [set({ reps: 5, updatedAt: T + 9 * MIN })] };
	const queue = [
		queued({ kind: 'set', id: 'a', at: T + MIN, changes: { reps: 7 } }),
		queued({ kind: 'set', id: 'ghost', at: T + MIN, changes: { reps: 7 } }),
		queued({ kind: 'entry', id: 'Ghost', at: T + MIN, changes: { note: 'x' } })
	];
	const merged = mergeLog(base, local({ answers, queue }), T + 2 * MIN, TZ);
	expect(ids(merged)).toEqual([['A', ['a']]]);
	expect(merged[0].sets[0].reps).toBe(7);
});

test('hidden records are away, and can come back', () => {
	const three = entry({
		sets: [0, 1, 2].map((n) => set({ id: `s${n}`, startedAt: T + n * MIN }))
	});
	expect(ids(mergeLog([three], local({ hidden: ['s0'] }), T + 3 * MIN, TZ))).toEqual([
		['A', ['s1', 's2']]
	]);
	const base = [entry({ sets: [running()] })];
	const queue = [start('b', 'A', T + MIN)];
	const hidden = mergeLog(base, local({ hidden: ['a'], queue }), T + 2 * MIN, TZ);
	expect(ids(hidden)).toEqual([['A', ['b']]]);
	const back = mergeLog(base, local({ queue }), T + 2 * MIN, TZ);
	expect(back[0].sets).toMatchObject([
		{ id: 'a', stoppedAt: T + MIN, durationMs: MIN },
		{ id: 'b', stoppedAt: null }
	]);
	expect(openEntry(mergeLog(base, local({ hidden: ['a'] }), T + 1, TZ))).toBeNull();
});

test('the sets of a deleted or hidden entry go with it', () => {
	const base = [entry({ sets: [set()] }), entry({ id: 'B', sets: [set({ id: 'b' })] })];
	expect(ids(mergeLog(base, local({ hidden: ['A'] }), T + MIN, TZ))).toEqual([['B', ['b']]]);
	const queue = [queued({ kind: 'entry', id: 'B', at: T, changes: { deletedAt: T } })];
	expect(ids(mergeLog(base, local({ queue }), T + MIN, TZ))).toEqual([['A', ['a']]]);
});

test('entries come by their start, also those without sets', () => {
	const base = [entry({ id: 'B', startedAt: T + 5 }), entry()];
	expect(ids(mergeLog(base, local(), T + 9, TZ))).toEqual([
		['A', []],
		['B', []]
	]);
});

test('nothing given is changed', () => {
	const base = [entry({ sets: [running()] })];
	const all = local({
		answers: { entries: [withoutSets(entry({ updatedAt: T + 5 }))], sets: [set({ id: 'c' })] },
		queue: [start('b', 'A', T + MIN)],
		hidden: ['c']
	});
	const before = structuredClone([base, all]);
	mergeLog(base, all, T + 2 * MIN, TZ);
	expect([base, all]).toEqual(before);
});

/** What one person does on one phone, as the requests it makes, in order. */
function anyHistory(r: Random): { items: QueueItem[]; end: number } {
	const items: QueueItem[] = [];
	let at = T;
	// Stopped only by the next start, which must then stay: a dropped one would leave
	// the set running for those who never saw it stop.
	let implicit = false;
	const later = (minutes: number) => (at += r.int(1, minutes * 60) * 1000);
	for (let e = 0; e < r.int(1, 3); e++) {
		items.push(newEntry(`E${e}`, at));
		for (let s = 0; s < r.int(1, 4); s++) {
			const id = `${e}${s}`;
			const from = at;
			items.push(start(id, `E${e}`, from));
			// The start of the next exercise stops the last set.
			later(2);
			if (!implicit && r.chance(0.15)) {
				implicit = true;
				break;
			}
			items.push(stop(id, from, at));
			if (!implicit && r.chance(0.1))
				items.push(queued({ kind: 'set', id, at, changes: { deletedAt: at } }));
			implicit = false;
			later(8);
		}
		if (r.chance(0.3)) {
			items.push(queued({ kind: 'entry', id: `E${e}`, at, changes: { finishedAt: at } }));
			later(9);
		}
	}
	return { items, end: at };
}

/** The laptop: stores each request and settles, as `db/log.ts` does. */
class Laptop {
	entries = new Map<string, LogEntry>();
	sets = new Map<string, LogSet>();

	all(): EntryWithSets[] {
		const sets = [...this.sets.values()].filter((s) => s.deletedAt === null);
		return [...this.entries.values()]
			.filter((e) => e.deletedAt === null)
			.map((e) => ({ ...e, sets: sets.filter((s) => s.entryId === e.id) }));
	}
	settle(now: number) {
		for (const { sets, ...record } of applyFixes(this.all(), settle(this.all(), now))) {
			this.entries.set(record.id, record);
			for (const s of sets) this.sets.set(s.id, s);
		}
	}
	take(item: QueueItem, now: number): LogEntry | LogSet {
		if (item.kind === 'entry') {
			const next = applyEntry(
				this.entries.get(item.id) ?? null,
				item.id,
				item.changes,
				item.at,
				TZ
			);
			this.entries.set(item.id, next!);
		} else {
			this.sets.set(
				item.id,
				applySet(this.sets.get(item.id) ?? null, item.id, item.changes, item.at)!
			);
		}
		this.settle(now);
		return (item.kind === 'entry' ? this.entries : this.sets).get(item.id)!;
	}
}

/**
 * Without `updatedAt`, and without entries that show nowhere: those have no set.
 * A set dropped later, or an exercise finished by hand, may already have ended the
 * one before it on the laptop, and an end is not taken back; then the ends aren't compared.
 */
const plain = (entries: EntryWithSets[], exactEnd = true) =>
	entries
		.filter((e) => e.sets.length > 0)
		.map((e) => ({
			...e,
			updatedAt: 0,
			finishedAt: exactEnd ? e.finishedAt : 0,
			sets: e.sets.map((s) => ({ ...s, updatedAt: 0 }))
		}));

test('however far the queue got, the page shows the same log', () => {
	for (let seed = 1; seed <= 1500; seed++) {
		const r = random(seed);
		const { items, end } = anyHistory(r);
		const now = end + r.int(0, 20) * MIN;
		const exact = !items.some(({ changes }) => 'deletedAt' in changes || 'finishedAt' in changes);
		const offline = plain(mergeLog([], local({ queue: items }), now, TZ), exact);

		const laptop = new Laptop();
		const answers: { entries: LogEntry[]; sets: LogSet[] } = { entries: [], sets: [] };
		// A page read at any moment: old, and settled at that moment.
		let base: EntryWithSets[] = [];
		const seen = (sent: number, name: string) => {
			// Requests whose answer was lost are both stored and still in the queue.
			const kept = Math.max(0, sent - r.int(0, 2));
			const view = mergeLog(
				r.shuffle([...base, ...base]),
				{
					answers: {
						entries: r.shuffle([...answers.entries, ...answers.entries]),
						sets: r.shuffle([...answers.sets, ...answers.sets])
					},
					queue: items.slice(kept),
					hidden: []
				},
				now,
				TZ
			);
			expect(plain(view, exact), `seed ${seed}, ${name} ${sent}`).toEqual(offline);
		};
		seen(0, 'before');
		items.forEach((item, index) => {
			const answer = laptop.take(item, now);
			if (r.chance(0.3)) laptop.take(item, now);
			if (item.kind === 'entry') answers.entries.push(answer as LogEntry);
			else answers.sets.push(answer as LogSet);
			if (r.chance(0.3)) base = structuredClone(laptop.all());
			if (r.chance(0.3)) laptop.settle(now);
			seen(index + 1, 'after');
		});
		base = [];
		const stored = mergeLog(laptop.all(), local(), now, TZ);
		expect(plain(stored, exact), `seed ${seed}, stored`).toEqual(offline);
	}
});
