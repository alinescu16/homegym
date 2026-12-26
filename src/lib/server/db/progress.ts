import type { DatabaseSync } from 'node:sqlite';
import type { LogType } from '../../domain/exercise.js';
import { bestOf, outlasts, type Best, type RecordRow } from '../../domain/records.js';
import { catalog } from '../library.js';
import { readLast } from './log.js';

/** `record`: weighed as the last time was, with or without the bar; null when nothing counts. */
export type TopRow = {
	exerciseId: string;
	name: string;
	entries: number;
	lastDay: string;
	record: RecordRow | null;
};

/** Which sets can be a record and which is the best, the same as `bestOf` says. */
const KINDS: { types: string; counts: string; order: string; best: string }[] = [
	{
		types: "'weight_reps'",
		counts: 'sets.weight_g IS NOT NULL AND (sets.reps IS NOT NULL OR sets.to_failure = 1)',
		order: 'sets.weight_g DESC, sets.reps DESC',
		best: 'sets.weight_g, sets.reps, NULL AS duration_ms'
	},
	{
		types: "'reps'",
		counts: 'sets.reps IS NOT NULL',
		order: 'sets.reps DESC',
		best: 'NULL AS weight_g, sets.reps, NULL AS duration_ms'
	},
	{
		types: "'time'",
		counts: 'sets.duration_ms IS NOT NULL',
		order: 'sets.duration_ms DESC',
		best: 'NULL AS weight_g, NULL AS reps, sets.duration_ms'
	}
];

/** The name of now; an exercise that left the catalog keeps the one it was logged with. */
const nameOf = (id: string, logged: unknown) => catalog().get(id)?.name ?? String(logged);

const ENTRY = 'exercise_id, log_type, bar_counted';
/** The sets that are done. */
const DONE = `FROM sets JOIN entries ON sets.entry_id = entries.id
  WHERE entries.deleted_at IS NULL AND sets.deleted_at IS NULL
    AND (sets.started_at IS NULL OR sets.stopped_at IS NOT NULL)`;

function toRecord(row: Record<string, unknown>): RecordRow {
	return {
		exerciseId: String(row.exercise_id),
		logType: row.log_type as LogType,
		barCounted: row.bar_counted === 1,
		best: {
			weightG: row.weight_g as number | null,
			reps: row.reps as number | null,
			durationMs: row.duration_ms as number | null
		}
	};
}

/** What was held with a weight: the record depends on the order, so all of it is read. */
function readHolds(db: DatabaseSync): RecordRow[] {
	const records = new Map<string, RecordRow>();
	const rows = db
		.prepare(
			`SELECT ${ENTRY}, sets.weight_g, NULL AS reps, sets.duration_ms ${DONE}
			   AND log_type = 'weight_time' AND sets.duration_ms IS NOT NULL
			 ORDER BY entries.started_at, entries.created_at, entries.id, sets.created_at, sets.id`
		)
		.all();
	for (const row of rows) {
		const next = toRecord(row);
		const key = `${next.exerciseId} ${next.barCounted}`;
		const known = records.get(key);
		if (!known || outlasts(next.best, known.best)) records.set(key, next);
	}
	return [...records.values()];
}

/** One for each exercise and `barCounted`. */
export function readRecords(db: DatabaseSync): RecordRow[] {
	const rows = KINDS.flatMap(({ types, counts, order, best }) =>
		db
			.prepare(
				`SELECT * FROM (
				   SELECT ${ENTRY}, ${best},
				     ROW_NUMBER() OVER (
				       PARTITION BY exercise_id, bar_counted
				       ORDER BY ${order}
				     ) AS place
				   ${DONE} AND log_type IN (${types}) AND ${counts}
				 ) WHERE place = 1`
			)
			.all()
	);
	return [...rows.map(toRecord), ...readHolds(db)];
}

/** Those logged most since `from`; of equals, the one done last. */
export function readTop(db: DatabaseSync, from: string, limit: number): TopRow[] {
	const records = readRecords(db);
	return db
		.prepare(
			`SELECT exercise_id, exercise_name, COUNT(*) AS entries, MAX(day) AS last_day,
			   (SELECT bar_counted FROM entries AS other
			    WHERE other.exercise_id = entries.exercise_id AND other.deleted_at IS NULL
			    ORDER BY other.started_at DESC LIMIT 1) AS last_bar
			 FROM entries
			 WHERE deleted_at IS NULL AND day >= ?
			   AND EXISTS (SELECT 1 FROM sets WHERE entry_id = entries.id AND sets.deleted_at IS NULL)
			 GROUP BY exercise_id ORDER BY COUNT(*) DESC, MAX(started_at) DESC, exercise_id LIMIT ?`
		)
		.all(from, limit)
		.map((row) => {
			const exerciseId = String(row.exercise_id);
			return {
				exerciseId,
				name: nameOf(exerciseId, row.exercise_name),
				entries: Number(row.entries),
				lastDay: String(row.last_day),
				record:
					records.find(
						(one) => one.exerciseId === exerciseId && one.barCounted === (row.last_bar === 1)
					) ?? null
			};
		});
}

/** The best of the times that began before `before`, only of those with the same mark. */
export function readBest(
	db: DatabaseSync,
	exerciseId: string,
	options: { barCounted: boolean; before: number; exceptId?: string }
): Best | null {
	const newestFirst = readLast(db, exerciseId, { ...options, limit: Number.MAX_SAFE_INTEGER });
	const logType = newestFirst[0]?.logType;
	if (!logType) return null;
	return bestOf(
		logType,
		newestFirst.toReversed().flatMap((entry) => (entry.logType === logType ? entry.sets : []))
	);
}
