import { error } from '@sveltejs/kit';
import { addDays, dayOf, weekOf } from '#lib/domain/day.js';
import { groupSets } from '#lib/domain/log-text.js';
import { chartPoints, RANGES, type Measure, type Range } from '#lib/domain/progress.js';
import { getDb } from '#lib/server/db/index.js';
import { readLast, settleLog } from '#lib/server/db/log.js';
import { getEnv } from '#lib/server/env.js';
import { getExercise } from '#lib/server/library.js';
import type { PageServerLoad } from './$types';

const DEFAULT_RANGE: Range = 90;

export const load: PageServerLoad = ({ params: { exerciseId }, url }) => {
	const db = getDb();
	const now = Date.now();
	settleLog(db, now);
	const exercise = getExercise(db, exerciseId);
	const entries = readLast(db, exerciseId, { limit: Number.MAX_SAFE_INTEGER });
	const latest = entries.at(0);
	if (!exercise && !latest) error(404);

	const today = dayOf(now, getEnv().tz);
	const chosen = RANGES.find((one) => String(one) === url.searchParams.get('zile'));
	const logType = exercise?.logType ?? latest!.logType;
	const measure: Measure =
		logType === 'weight_reps' && url.searchParams.get('masura') === 'total' ? 'total' : 'best';
	const range = chosen ?? DEFAULT_RANGE;
	const barCounted = latest?.barCounted ?? true;
	const compared = entries.filter((entry) => entry.barCounted === barCounted);
	const start = range === 'tot' ? (compared.at(-1)?.day ?? today) : addDays(today, 1 - range);
	const from = logType === 'walk' ? weekOf(start)[0] : start;
	return {
		today,
		name: exercise?.name ?? latest!.exerciseName,
		logType,
		range,
		/** The first day of the axis, which ends today. */
		from,
		measure,
		points: chartPoints(compared, {
			logType,
			measure,
			eachSide: exercise?.eachSide ?? false,
			from,
			today
		}),
		barCounted,
		/** Some entries can't be compared with the latest one. */
		leftOut: entries.some((entry) => entry.barCounted !== barCounted),
		/** All, the newest first; only what is shown of them, since there can be hundreds. */
		entries: entries.map((entry) => ({
			id: entry.id,
			day: entry.day,
			text: groupSets(entry),
			hasNote: entry.note !== ''
		}))
	};
};
