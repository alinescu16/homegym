import { dayOf } from '#lib/domain/day.js';
import { readWeek } from '#lib/server/calendar.js';
import { getDb } from '#lib/server/db/index.js';
import { readPlan } from '#lib/server/db/plans.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import { withMedia } from '#lib/server/media.js';
import { suggestions } from '#lib/server/rules.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const db = getDb();
	const now = Date.now();
	const today = dayOf(now, getEnv().tz);
	const library = listExercises(db);
	return {
		today,
		plan: readPlan(db, today),
		library: withMedia(library, getEnv().mediaDir),
		week: readWeek(db, getEnv().tz, now),
		/** The weights to begin with, by exercise id. */
		suggested: Object.fromEntries(
			[...suggestions(db, library, now)].map(([id, { weightG }]) => [id, weightG])
		)
	};
};
