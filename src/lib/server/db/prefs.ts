import type { DatabaseSync } from 'node:sqlite';

/** `null`: the default of the catalog. */
export type ExercisePrefs = { hidden: boolean | null; restS: number | null };

/** By exercise id; exercises without preferences aren't there. */
export function getPrefs(db: DatabaseSync): Map<string, ExercisePrefs> {
	const rows = db.prepare('SELECT exercise_id, hidden, rest_s FROM exercise_prefs').all();
	return new Map(
		rows.map((row) => [
			String(row.exercise_id),
			{
				hidden: row.hidden === null ? null : row.hidden === 1,
				restS: row.rest_s as number | null
			}
		])
	);
}

/** `null` brings a default back; a field left out keeps what is stored. */
export function setPrefs(
	db: DatabaseSync,
	id: string,
	change: { [Field in keyof ExercisePrefs]?: ExercisePrefs[Field] | undefined }
): ExercisePrefs {
	const stored = getPrefs(db).get(id) ?? { hidden: null, restS: null };
	const next: ExercisePrefs = {
		hidden: change.hidden === undefined ? stored.hidden : change.hidden,
		restS: change.restS === undefined ? stored.restS : change.restS
	};
	db.prepare(
		`INSERT INTO exercise_prefs (exercise_id, hidden, rest_s) VALUES (?, ?, ?)
		 ON CONFLICT (exercise_id) DO UPDATE SET hidden = excluded.hidden, rest_s = excluded.rest_s`
	).run(id, next.hidden === null ? null : Number(next.hidden), next.restS);
	return next;
}
