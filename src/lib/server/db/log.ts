import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import {
	applyEntry,
	applyFixes,
	applySet,
	liveSets,
	openEntry,
	settle,
	type EntryChanges,
	type EntryWithSets,
	type LogEntry,
	type LogSet,
	type SetChanges
} from '../../domain/log.js';
import { catalog } from '../library.js';
import { transaction } from './migrate.js';

export type Written<T> =
	| { status: 200; record: T; changed: boolean }
	| { status: 400 | 409; error: string; code?: 'missing_parent' };

type Row = Record<string, SQLOutputValue>;

const ENTRY_COLUMNS = {
	id: 'id',
	exerciseId: 'exercise_id',
	exerciseName: 'exercise_name',
	logType: 'log_type',
	load: 'load',
	day: 'day',
	startedAt: 'started_at',
	finishedAt: 'finished_at',
	closedByHand: 'closed_by_hand',
	planItemId: 'plan_item_id',
	targetSets: 'target_sets',
	targetLow: 'target_low',
	targetHigh: 'target_high',
	barCounted: 'bar_counted',
	feel: 'feel',
	note: 'note',
	createdAt: 'created_at',
	updatedAt: 'updated_at',
	deletedAt: 'deleted_at'
} satisfies Record<keyof LogEntry, string>;

const SET_COLUMNS = {
	id: 'id',
	entryId: 'entry_id',
	startedAt: 'started_at',
	stoppedAt: 'stopped_at',
	durationMs: 'duration_ms',
	reps: 'reps',
	toFailure: 'to_failure',
	weightG: 'weight_g',
	pace: 'pace',
	createdAt: 'created_at',
	updatedAt: 'updated_at',
	deletedAt: 'deleted_at'
} satisfies Record<keyof LogSet, string>;

/** Columns that hold 0 or 1. */
const FLAGS: ReadonlySet<string> = new Set(['barCounted', 'closedByHand', 'toFailure']);

const ENTRY_LIST = Object.values(ENTRY_COLUMNS).join(', ');
const SET_LIST = Object.values(SET_COLUMNS).join(', ');

function fromRow(columns: Record<string, string>, row: Row): unknown {
	return Object.fromEntries(
		Object.entries(columns).map(([field, column]) => [
			field,
			FLAGS.has(field) ? row[column] === 1 : row[column]
		])
	);
}
const toEntry = (row: Row) => fromRow(ENTRY_COLUMNS, row) as LogEntry;
const toSet = (row: Row) => fromRow(SET_COLUMNS, row) as LogSet;

function store(
	db: DatabaseSync,
	table: 'entries' | 'sets',
	columns: Record<string, string>,
	record: LogEntry | LogSet
): void {
	const names = Object.values(columns);
	const values = Object.keys(columns).map((field): SQLInputValue => {
		const value = record[field as keyof typeof record] as SQLInputValue | boolean;
		return typeof value === 'boolean' ? Number(value) : value;
	});
	db.prepare(
		`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})
		 ON CONFLICT (id) DO UPDATE SET ${names.map((name) => `${name} = excluded.${name}`).join(', ')}`
	).run(...values);
}
const storeEntry = (db: DatabaseSync, entry: LogEntry) =>
	store(db, 'entries', ENTRY_COLUMNS, entry);
const storeSet = (db: DatabaseSync, set: LogSet) => store(db, 'sets', SET_COLUMNS, set);

function findEntry(db: DatabaseSync, id: string): LogEntry | null {
	const row = db.prepare(`SELECT ${ENTRY_LIST} FROM entries WHERE id = ?`).get(id);
	return row ? toEntry(row) : null;
}

function findSet(db: DatabaseSync, id: string): LogSet | null {
	const row = db.prepare(`SELECT ${SET_LIST} FROM sets WHERE id = ?`).get(id);
	return row ? toSet(row) : null;
}

/** Live entries with their live sets; `where` and what follows is SQL about `entries`. */
function load(db: DatabaseSync, where: string, ...values: SQLInputValue[]): EntryWithSets[] {
	const entries = db
		.prepare(`SELECT ${ENTRY_LIST} FROM entries WHERE deleted_at IS NULL AND ${where}`)
		.all(...values)
		.map(toEntry);
	const sets = db
		.prepare(
			`SELECT ${SET_LIST} FROM sets
			 WHERE entry_id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL`
		)
		.all(JSON.stringify(entries.map(({ id }) => id)))
		.map(toSet);
	const setsOf = Map.groupBy(sets, ({ entryId }) => entryId);
	return entries.map((entry) => ({ ...entry, sets: liveSets(setsOf.get(entry.id) ?? []) }));
}

const LIVE_SET = 'sets.entry_id = entries.id AND sets.deleted_at IS NULL';
const HAS_SET = `EXISTS (SELECT 1 FROM sets WHERE ${LIVE_SET})`;
const IS_RUNNING = 'sets.started_at IS NOT NULL AND sets.stopped_at IS NULL';

/** The entries the rules could change; a long history stays out of it. */
function loadUnsettled(db: DatabaseSync): EntryWithSets[] {
	const { since } = db
		.prepare(
			`SELECT MIN(sets.started_at) AS since FROM sets JOIN entries ON ${LIVE_SET}
			 WHERE entries.deleted_at IS NULL AND ${IS_RUNNING}`
		)
		.get()!;
	return load(
		db,
		`(finished_at IS NULL
		  OR EXISTS (SELECT 1 FROM sets WHERE ${LIVE_SET} AND sets.started_at >= entries.finished_at)
		  -- The sets begun after a running one say when it ended.
		  OR EXISTS (SELECT 1 FROM sets WHERE ${LIVE_SET} AND sets.started_at >= ?))`,
		since
	);
}

/** Writes what `settle` finds; true if there was anything. */
export function settleLog(db: DatabaseSync, now: number): boolean {
	const entries = loadUnsettled(db);
	const fixes = settle(entries, now);
	if (fixes.length === 0) return false;
	const fixedIds = new Set(fixes.map(({ id }) => id));
	const write = () => {
		for (const { sets, ...entry } of applyFixes(entries, fixes)) {
			if (fixedIds.has(entry.id)) storeEntry(db, entry);
			for (const set of sets) if (fixedIds.has(set.id)) storeSet(db, set);
		}
	};
	transaction(db, write);
	return true;
}

const REFUSED = { status: 400, error: 'Datele trimise nu sunt corecte.' } as const;

/**
 * One change to an entry, made at `at` on the clock of the server. A repeated
 * request changes nothing. Gives the record as it is once the log is settled.
 */
export function writeEntry(
	db: DatabaseSync,
	id: string,
	{ at, ...input }: EntryChanges & { at: number },
	now: number,
	tz: string
): Written<LogEntry> {
	return transaction(db, () => {
		const stored = findEntry(db, id);
		let next = applyEntry(stored, id, input, Math.min(at, now), tz);
		if (!next) return REFUSED;
		if (!stored) {
			const exercise = catalog().get(next.exerciseId);
			if (!exercise) return { status: 400, error: 'Exercițiul nu există.' };
			const { name, logType, load } = exercise;
			next = { ...next, exerciseName: name, logType, load };
		}
		if (next !== stored) storeEntry(db, next);
		const settled = settleLog(db, now);
		return { status: 200, record: findEntry(db, id)!, changed: next !== stored || settled };
	});
}

/** The same for a set. One whose entry was deleted is stored, and shows nowhere. */
export function writeSet(
	db: DatabaseSync,
	id: string,
	{ at, ...changes }: SetChanges & { at: number },
	now: number
): Written<LogSet> {
	return transaction(db, () => {
		const stored = findSet(db, id);
		const next = applySet(stored, id, changes, Math.min(at, now));
		if (!next) return REFUSED;
		if (!stored && !findEntry(db, next.entryId)) {
			return {
				status: 409,
				error: 'Exercițiul acestui set nu a ajuns încă.',
				code: 'missing_parent'
			};
		}
		if (next !== stored) {
			const { startedAt, stoppedAt } = next;
			if (stoppedAt !== null && (startedAt === null || stoppedAt < startedAt)) return REFUSED;
			storeSet(db, next);
		}
		const settled = settleLog(db, now);
		return { status: 200, record: findSet(db, id)!, changed: next !== stored || settled };
	});
}

/** A live entry, or null. */
export function readEntry(db: DatabaseSync, id: string, now: number): EntryWithSets | null {
	settleLog(db, now);
	return load(db, 'id = ?', id)[0] ?? null;
}

export function isEntryDeleted(db: DatabaseSync, id: string): boolean {
	return (findEntry(db, id)?.deletedAt ?? null) !== null;
}

/** The entry that is going on, on any device. */
export function readOpen(db: DatabaseSync, now: number): EntryWithSets | null {
	settleLog(db, now);
	return openEntry(
		load(
			db,
			`(finished_at IS NULL OR EXISTS (SELECT 1 FROM sets WHERE ${LIVE_SET} AND ${IS_RUNNING}))`
		)
	);
}

/** The entries of the days `from` to `to`, both included, by their start. */
export function readDays(db: DatabaseSync, from: string, to: string, now: number): EntryWithSets[] {
	settleLog(db, now);
	return load(
		db,
		`day BETWEEN ? AND ? AND ${HAS_SET} ORDER BY started_at, created_at, id`,
		from,
		to
	);
}

/** Every live entry, also one without sets, by its start. */
export function readAll(db: DatabaseSync, now: number): EntryWithSets[] {
	settleLog(db, now);
	return load(db, 'TRUE ORDER BY started_at, created_at, id');
}

/** The last times an exercise was done, newest first. */
export function readLast(
	db: DatabaseSync,
	exerciseId: string,
	{
		barCounted,
		before,
		exceptId,
		limit
	}: {
		barCounted?: boolean | undefined;
		before?: number | undefined;
		exceptId?: string | undefined;
		limit: number;
	}
): EntryWithSets[] {
	return load(
		db,
		`exercise_id = ? AND ${HAS_SET} AND id IS NOT ? AND started_at < ? AND bar_counted IN (?, ?)
		 ORDER BY started_at DESC, created_at DESC, id DESC LIMIT ?`,
		exerciseId,
		exceptId ?? null,
		before ?? Number.MAX_SAFE_INTEGER,
		Number(barCounted ?? false),
		Number(barCounted ?? true),
		limit
	);
}

/** The oldest day with a set. */
export function readFirstDay(db: DatabaseSync): string | null {
	const { day } = db
		.prepare(`SELECT MIN(day) AS day FROM entries WHERE deleted_at IS NULL AND ${HAS_SET}`)
		.get()!;
	return day as string | null;
}

/** When the last set ended, or was written if it had no clock. */
export function readLastSetAt(
	db: DatabaseSync,
	now: number,
	exceptEntryId?: string
): number | null {
	settleLog(db, now);
	const { at } = db
		.prepare(
			`SELECT MAX(CASE WHEN sets.started_at IS NULL THEN sets.created_at ELSE sets.stopped_at END) AS at
			 FROM sets JOIN entries ON ${LIVE_SET}
			 WHERE entries.deleted_at IS NULL AND entries.id IS NOT ?`
		)
		.get(exceptEntryId ?? null)!;
	return at as number | null;
}

/** Different exercises, the last done first; only those still in the catalog. */
export function readRecent(
	db: DatabaseSync,
	limit: number
): { exerciseId: string; name: string }[] {
	return db
		.prepare(
			`SELECT exercise_id FROM entries WHERE deleted_at IS NULL AND ${HAS_SET}
			 GROUP BY exercise_id ORDER BY MAX(started_at) DESC, exercise_id`
		)
		.all()
		.flatMap((row) => {
			const exercise = catalog().get(String(row.exercise_id));
			return exercise ? { exerciseId: exercise.id, name: exercise.name } : [];
		})
		.slice(0, limit);
}
