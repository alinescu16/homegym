import type { EntryWithSets, LogEntry, LogSet } from './log.js';

/** 11:05 in Bucharest, on 25 December 2026. */
export const T = Date.UTC(2026, 11, 25, 9, 5);
export const TZ = 'Europe/Bucharest';
export const MIN = 60_000;

/** A stopped set of 10 reps, 40 s long, unless said otherwise. */
export function set(fields: Partial<LogSet> = {}): LogSet {
	const startedAt = fields.startedAt === undefined ? T : fields.startedAt;
	const stoppedAt =
		fields.stoppedAt === undefined
			? startedAt === null
				? null
				: startedAt + 40_000
			: fields.stoppedAt;
	const durationMs = startedAt === null || stoppedAt === null ? null : stoppedAt - startedAt;
	const createdAt = fields.createdAt ?? startedAt ?? T;
	return {
		id: 'a',
		entryId: 'A',
		durationMs,
		reps: 10,
		toFailure: false,
		weightG: null,
		pace: null,
		updatedAt: stoppedAt ?? createdAt,
		deletedAt: null,
		...fields,
		startedAt,
		stoppedAt,
		createdAt
	};
}

/** A set that still runs. */
export function running(fields: Partial<LogSet> = {}): LogSet {
	return set({ reps: null, ...fields, stoppedAt: null });
}

/** A set written without the clock. */
export function unclocked(fields: Partial<LogSet> = {}): LogSet {
	return set({ ...fields, startedAt: null, stoppedAt: null });
}

/** An unfinished entry; its sets get its id. */
export function entry(fields: Partial<EntryWithSets> = {}): EntryWithSets {
	const id = fields.id ?? 'A';
	const startedAt = fields.startedAt ?? T;
	return {
		id,
		exerciseId: 'pushup',
		exerciseName: 'Push-up',
		logType: 'reps',
		load: 'none',
		day: '2026-12-25',
		startedAt,
		finishedAt: null,
		closedByHand: false,
		planItemId: null,
		targetSets: null,
		targetLow: null,
		targetHigh: null,
		barCounted: true,
		feel: null,
		note: '',
		createdAt: startedAt,
		updatedAt: startedAt,
		deletedAt: null,
		...fields,
		sets: (fields.sets ?? []).map((s) => ({ ...s, entryId: id }))
	};
}

export function withoutSets(whole: EntryWithSets): LogEntry {
	const { sets, ...record } = whole;
	void sets;
	return record;
}

/** Repeatable random numbers, so that a failing case can be run again by its seed. */
export function random(seed: number) {
	let state = seed;
	const next = (): number => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
	const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
	return {
		int,
		chance: (share: number) => next() < share,
		pick: <V>(list: readonly V[]): V => list[int(0, list.length - 1)],
		shuffle<V>(list: readonly V[]): V[] {
			const copy = [...list];
			for (let i = copy.length - 1; i > 0; i--) {
				const j = int(0, i);
				[copy[i], copy[j]] = [copy[j], copy[i]];
			}
			return copy;
		}
	};
}
export type Random = ReturnType<typeof random>;
