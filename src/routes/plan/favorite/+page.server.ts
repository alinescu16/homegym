import { dayOf } from '#lib/domain/day.js';
import { getDb } from '#lib/server/db/index.js';
import { readRecent } from '#lib/server/db/log.js';
import { readFavourites, readPlan } from '#lib/server/db/plans.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import { suggestions } from '#lib/server/rules.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const db = getDb();
	const now = Date.now();
	const today = dayOf(now, getEnv().tz);
	const favourites = readFavourites(db);
	const used = new Set(favourites.flatMap(({ items }) => items.map((item) => item.exerciseId)));
	const library = listExercises(db).filter(({ id }) => used.has(id));
	// For what was never done the advice is only the lightest weight; the stored one was chosen.
	const done = new Set(readRecent(db, Infinity).map(({ exerciseId }) => exerciseId));
	const known = library.filter(({ id }) => done.has(id));
	return {
		today,
		plan: readPlan(db, today),
		favourites,
		/** Of the exercises in them. */
		library,
		suggested: Object.fromEntries(
			[...suggestions(db, known, now)].map(([id, { weightG }]) => [id, weightG])
		)
	};
};
