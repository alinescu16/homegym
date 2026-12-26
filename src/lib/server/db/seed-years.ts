import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { addDays, atTime, weekOf } from '../../domain/day.js';
import type { LogType } from '../../domain/exercise.js';
import { random } from '../../domain/log-fixtures.js';

const EXERCISES: Record<LogType, string[]> = {
	weight_reps:
		'bench floorpress deadlift rdl ohp bbrow goodmorning hipthrust goblet lmdeadlift vrow lmpress curl'.split(
			' '
		),
	reps: 'pushup fullpushup split standup squatjump airsquat handlepushup pike dip bridge deadbug birddog legraise situp'.split(
		' '
	),
	time: 'plank wallsit march climber bearcrawl flutter hipflexor deepsquat hamstring'.split(' '),
	weight_time: ['suitcase', 'farmer'],
	walk: ['walk', 'ruck']
};

const read = (file: string) =>
	JSON.parse(readFileSync(resolve('data', file), 'utf8')) as Record<
		string,
		{ name: string; load: string }
	>;

/**
 * For tests only: a made-up log that ends on `today`, five days of a week, five exercises a day,
 * four sets of each, slowly getting better. Three years are about 15,000 sets of 40 exercises.
 */
export function seedYears(
	db: DatabaseSync,
	{ today, tz, days = 3 * 365 }: { today: string; tz: string; days?: number }
): void {
	const [names, facts] = [read('exercises.base.json'), read('exercises.app.json')];
	const all = (Object.keys(EXERCISES) as LogType[]).flatMap((logType) =>
		EXERCISES[logType].map((id) => ({
			id,
			logType,
			name: names[id].name,
			load: facts[id].load
		}))
	);
	const dice = random(7);
	const newEntry = db.prepare(
		`INSERT INTO entries (id, exercise_id, exercise_name, log_type, load, day, started_at, finished_at, bar_counted, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	);
	const newSet = db.prepare(
		`INSERT INTO sets (id, entry_id, started_at, stopped_at, duration_ms, reps, to_failure, weight_g, pace, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	);
	let made = 0;
	const id = () => `00000000-0000-4000-8000-${String(++made).padStart(12, '0')}`;
	db.exec('BEGIN');
	for (let ago = days; ago >= 0; ago--) {
		const day = addDays(today, -ago);
		if ([3, 6].includes(weekOf(day).indexOf(day))) continue;
		// From 0 to 1 over the whole time.
		const progress = days === 0 ? 1 : 1 - ago / days;
		// Bench press often enough for a long line; the others by turns.
		const others = dice.shuffle(all.slice(1)).slice(0, 4);
		for (const [index, exercise] of [...(dice.chance(0.6) ? [all[0]] : []), ...others].entries()) {
			const startedAt = atTime(day, '07:00', tz) + index * 20 * 60_000;
			const timed = exercise.logType !== 'weight_reps' && exercise.logType !== 'reps';
			const count = exercise.logType === 'walk' ? 1 : 4;
			const long =
				exercise.logType === 'walk' ? dice.int(20, 40) * 60 : dice.int(20, 40 + progress * 60);
			const step = (timed ? long : 40) * 1000 + 90_000;
			const entryId = id();
			const end = startedAt + (count - 1) * step + step - 90_000;
			const barCounted = exercise.load.startsWith('dumbbell') ? 0 : 1;
			newEntry.run(
				entryId,
				exercise.id,
				exercise.name,
				exercise.logType,
				exercise.load,
				day,
				startedAt,
				end,
				barCounted,
				startedAt,
				end
			);
			for (let n = 0; n < count; n++) {
				const from = startedAt + n * step;
				const durationMs = step - 90_000;
				const toFailure = !timed && dice.chance(0.05);
				newSet.run(
					id(),
					entryId,
					from,
					from + durationMs,
					durationMs,
					timed || toFailure ? null : dice.int(6, 8 + Math.round(progress * 6)),
					Number(toFailure),
					exercise.logType.startsWith('weight')
						? 20_000 + 2500 * (Math.round(progress * 16) + dice.int(0, 3))
						: null,
					exercise.logType === 'walk' ? (dice.chance(0.5) ? 'easy' : 'brisk') : null,
					from,
					from + durationMs
				);
			}
		}
	}
	db.exec('COMMIT');
}
