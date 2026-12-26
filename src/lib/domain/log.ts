import { dayOf } from './day.js';
import type { Media } from './media.js';
import type { ExerciseDetail, LogType, Muscle } from './exercise.js';
import type { PlanItem } from './plan.js';
import type { BuildableWeight, Load } from './plates.js';
import type { Suggestion } from './progression.js';
import type { Best } from './records.js';

export type Feel = 'easy' | 'right' | 'hard';
export type Pace = 'easy' | 'brisk';

/** One exercise done in one go. */
export type LogEntry = {
	id: string;
	exerciseId: string;
	exerciseName: string;
	logType: LogType;
	load: Load;
	/** The day it started, also when it passes midnight. */
	day: string;
	startedAt: number;
	finishedAt: number | null;
	/** Whether the user ended it, with "Gata exercițiul"; false also while it is open. */
	closedByHand: boolean;
	planItemId: string | null;
	targetSets: number | null;
	targetLow: number | null;
	targetHigh: number | null;
	barCounted: boolean;
	feel: Feel | null;
	note: string;
	createdAt: number;
	/** Grows with every change, so of two copies the larger one is newer. */
	updatedAt: number;
	deletedAt: number | null;
};

/** Without `startedAt` it was written without the clock. */
export type LogSet = {
	id: string;
	entryId: string;
	startedAt: number | null;
	stoppedAt: number | null;
	durationMs: number | null;
	reps: number | null;
	toFailure: boolean;
	weightG: number | null;
	pace: Pace | null;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
};

/** Live sets only, in order. */
export type EntryWithSets = LogEntry & { sets: LogSet[] };

// `finishedAt`, `stoppedAt` and `deletedAt` have no null: nothing takes them back.
// Nor is `closedByHand` ever sent: `finishedAt` in a change says it.
export type EntryChanges = Partial<
	Omit<LogEntry, 'id' | 'day' | 'updatedAt' | 'finishedAt' | 'closedByHand' | 'deletedAt'>
> & { finishedAt?: number; deletedAt?: number };
export type SetChanges = Partial<Omit<LogSet, 'id' | 'updatedAt' | 'stoppedAt' | 'deletedAt'>> & {
	stoppedAt?: number;
	deletedAt?: number;
};

const ENTRY_REQUIRED = [
	'exerciseId',
	'exerciseName',
	'logType',
	'load',
	'startedAt',
	'createdAt',
	'barCounted'
] as const;
const ENTRY_FIXED: ReadonlySet<string> = new Set([
	'exerciseId',
	'exerciseName',
	'logType',
	'load',
	'barCounted',
	'createdAt'
]);
const SET_REQUIRED = ['entryId', 'createdAt'] as const;
const SET_FIXED: ReadonlySet<string> = new Set(['entryId', 'createdAt', 'startedAt']);

/** The changed fields, or null when nothing changes. */
function difference<R extends object>(
	stored: R,
	changes: object,
	fixed: ReadonlySet<string>
): Partial<R> | null {
	const changed = Object.entries(changes).filter(
		([field, value]) =>
			value !== undefined && !fixed.has(field) && stored[field as keyof R] !== value
	);
	return changed.length ? (Object.fromEntries(changed) as Partial<R>) : null;
}

function isComplete(changes: object, required: readonly string[]): boolean {
	return required.every((field) => (changes as Record<string, unknown>)[field] !== undefined);
}

/** The entry after a change made at `at`; null when it is new and a required field is missing. */
export function applyEntry(
	stored: LogEntry | null,
	id: string,
	input: EntryChanges,
	at: number,
	tz: string
): LogEntry | null {
	// Only a person sends an end; the other one is found by `settle`.
	const changes = input.finishedAt === undefined ? input : { ...input, closedByHand: true };
	if (!stored) {
		if (!isComplete(changes, ENTRY_REQUIRED)) return null;
		const { startedAt, ...rest } = changes as EntryChanges & Pick<LogEntry, 'startedAt'>;
		return {
			finishedAt: null,
			closedByHand: false,
			planItemId: null,
			targetSets: null,
			targetLow: null,
			targetHigh: null,
			feel: null,
			note: '',
			deletedAt: null,
			...(difference({}, rest, new Set()) as Pick<LogEntry, (typeof ENTRY_REQUIRED)[number]>),
			id,
			startedAt,
			day: dayOf(startedAt, tz),
			updatedAt: at
		};
	}
	const changed = stored.deletedAt === null && difference(stored, changes, ENTRY_FIXED);
	if (!changed) return stored;
	const next = { ...stored, ...changed, updatedAt: Math.max(stored.updatedAt + 1, at) };
	if (changed.startedAt !== undefined) next.day = dayOf(changed.startedAt, tz);
	return next;
}

/** The set after a change made at `at`; null when it is new and a required field is missing. */
export function applySet(
	stored: LogSet | null,
	id: string,
	changes: SetChanges,
	at: number
): LogSet | null {
	if (!stored) {
		if (!isComplete(changes, SET_REQUIRED)) return null;
		return {
			startedAt: null,
			stoppedAt: null,
			durationMs: null,
			reps: null,
			toFailure: false,
			weightG: null,
			pace: null,
			deletedAt: null,
			...(difference({}, changes, new Set()) as Pick<LogSet, (typeof SET_REQUIRED)[number]>),
			id,
			updatedAt: at
		};
	}
	const changed = stored.deletedAt === null && difference(stored, changes, SET_FIXED);
	if (!changed) return stored;
	return { ...stored, ...changed, updatedAt: Math.max(stored.updatedAt + 1, at) };
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Those not deleted, in the order that numbers them. */
export function liveSets(sets: LogSet[]): LogSet[] {
	return sets
		.filter((set) => set.deletedAt === null)
		.sort((a, b) => a.createdAt - b.createdAt || byId(a, b));
}

/** The rest between a set and the next one, or null when it isn't known. */
export function restAfter(sets: LogSet[], index: number): number | null {
	const from = sets[index]?.stoppedAt;
	const to = sets[index + 1]?.startedAt;
	return from == null || to == null || to < from ? null : to - from;
}

/** Of a clocked set the stop moves too, but never past the moment of the correction. */
export function correctDuration(set: LogSet, durationMs: number, at: number): SetChanges {
	if (set.startedAt === null) return { durationMs };
	return {
		durationMs,
		stoppedAt: Math.max(set.startedAt, Math.min(set.startedAt + durationMs, at))
	};
}

type ClockedSet = LogSet & { startedAt: number };

function isClocked(set: LogSet): set is ClockedSet {
	return set.startedAt !== null && set.deletedAt === null;
}

function isRunning(set: LogSet): set is ClockedSet {
	return isClocked(set) && set.stoppedAt === null;
}

const STALE_MS = 30 * 60_000;
const STALE_LONG_MS = 4 * 60 * 60_000;

/** Running for so long that it was probably forgotten; `long` is for walks and mobility. */
export function isStale(set: LogSet, long: boolean, now: number): boolean {
	return isRunning(set) && now - set.startedAt > (long ? STALE_LONG_MS : STALE_MS);
}

/** The last stop or change of a set; an entry without live sets has only its own change. */
export function lastActivity(entry: EntryWithSets): number {
	const sets = liveSets(entry.sets);
	if (sets.length === 0) return entry.updatedAt;
	return Math.max(...sets.map((set) => Math.max(set.stoppedAt ?? 0, set.updatedAt)));
}

export const AUTO_FINISH_MS = 600_000;

/**
 * What `settle` found. Only here can `finishedAt` be null: no request can say that. An entry
 * it opens or ends is no longer closed by hand.
 */
export type Fix =
	| { kind: 'set'; id: string; changes: { stoppedAt: number; durationMs: number } }
	| { kind: 'entry'; id: string; changes: { finishedAt: number | null } };

const hasRunning = (entry: EntryWithSets) => entry.sets.some(isRunning);

/** The one that would stay open comes last: a running set, then activity, then creation. */
function byClaim(a: EntryWithSets, b: EntryWithSets): number {
	return (
		Number(hasRunning(a)) - Number(hasRunning(b)) ||
		lastActivity(a) - lastActivity(b) ||
		a.createdAt - b.createdAt ||
		byId(a, b)
	);
}

/** A set begun after the end proves that the exercise went on. */
function isUnfinished({ finishedAt, sets }: EntryWithSets): boolean {
	return finishedAt === null || sets.some((set) => isClocked(set) && set.startedAt >= finishedAt);
}

/**
 * What must change so that at most one set runs and at most one entry is open,
 * and only within 10 minutes of its last activity. The order of `entries`
 * doesn't matter, and once the fixes are applied there is nothing left to fix.
 */
export function settle(entries: EntryWithSets[], now: number): Fix[] {
	const live = entries.filter((entry) => entry.deletedAt === null);
	const clocked = live
		.flatMap((entry) => entry.sets.filter(isClocked))
		.sort((a, b) => a.startedAt - b.startedAt || a.createdAt - b.createdAt || byId(a, b));
	// Only one set runs in the whole app, so any later start proves that this one had
	// ended, also when the later set has been stopped since.
	const setFixes = clocked.slice(0, -1).flatMap((set, index): Fix[] => {
		if (!isRunning(set)) return [];
		const stoppedAt = clocked[index + 1].startedAt;
		return [
			{ kind: 'set', id: set.id, changes: { stoppedAt, durationMs: stoppedAt - set.startedAt } }
		];
	});

	const judged = applyFixes(live, setFixes).filter(isUnfinished).sort(byClaim);
	const entryFixes = judged.flatMap((entry, index): Fix[] => {
		const last = lastActivity(entry);
		const open = index === judged.length - 1 && (hasRunning(entry) || now - last < AUTO_FINISH_MS);
		const finishedAt = open ? null : last;
		if (finishedAt === entry.finishedAt) return [];
		return [{ kind: 'entry', id: entry.id, changes: { finishedAt } }];
	});
	return [...setFixes, ...entryFixes];
}

/** Copies with the fixes. The only code that can open an entry again. */
export function applyFixes(entries: EntryWithSets[], fixes: Fix[]): EntryWithSets[] {
	if (fixes.length === 0) return entries;
	const of = (kind: Fix['kind']) =>
		new Map(fixes.filter((fix) => fix.kind === kind).map((fix) => [fix.id, fix.changes]));
	const entryFixes = of('entry');
	const setFixes = of('set');
	const fixed = <R extends LogEntry | LogSet>(record: R, changes: object | undefined): R =>
		changes ? { ...record, ...changes, updatedAt: record.updatedAt + 1 } : record;
	return entries.map((entry) => ({
		...fixed(entry, entryFixes.get(entry.id)),
		...(entryFixes.has(entry.id) ? { closedByHand: false } : {}),
		sets: entry.sets.map((set) => fixed(set, setFixes.get(set.id)))
	}));
}

/** The entry with the running set, else the unfinished one; it needs a live set. */
export function openEntry(entries: EntryWithSets[]): EntryWithSets | null {
	const open = entries.filter(
		(entry) =>
			entry.deletedAt === null &&
			(hasRunning(entry) || (entry.finishedAt === null && liveSets(entry.sets).length > 0))
	);
	return open.sort(byClaim).at(-1) ?? null;
}

/** What logging and totals need to know of an exercise; `main` is empty when its sets aren't counted. */
export type ExerciseInfo = {
	name: string;
	restS: number;
	/** Walks and mobility, whose sets take long. */
	long: boolean;
	main: Muscle[];
	/** Those that only help; empty like `main`. */
	help: Muscle[];
};

/** `GET /api/state`: what every page needs. */
export type AppState = {
	serverNow: number;
	tz: string;
	open: EntryWithSets | null;
	/** The time before of the same exercise: with it, its set can be stopped from another page. */
	openLast: EntryWithSets | null;
	exercises: Record<string, ExerciseInfo>;
	restSound: boolean;
};

/** Where an exercise stands in the plan of today. */
export type LogPlan = {
	item: PlanItem;
	/** From 1. */
	position: number;
	total: number;
	/** The one of the plan. */
	day: string;
	/** All of that day with this exercise: their sets count for the item too. */
	entries: EntryWithSets[];
	/** The first of the others that isn't done. */
	next: { id: string; exerciseId: string; name: string } | null;
};

/** `GET /api/log/<entry id>`: the entry is null until its first set, the exercise once out of the catalog. */
export type LogPageData = {
	entry: EntryWithSets | null;
	exercise: ExerciseDetail | null;
	/** Its picture and videos; null without any. */
	media: Media | null;
	last: EntryWithSets | null;
	/** What a record has to beat: the best of all times before this entry. */
	best: Best | null;
	weights: BuildableWeight[];
	barCounted: boolean;
	/** For this time, from the times before; null for what isn't done with weight and reps. */
	suggestion: Suggestion | null;
	/** When the last set of any other entry ended. */
	lastSetAt: number | null;
	/** When the exercise is in the plan of today, wherever it was started from. */
	plan: LogPlan | null;
};
