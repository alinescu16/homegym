import { dayOf, weekOf } from '#lib/domain/day.js';
import { readHistory } from '#lib/server/calendar.js';
import { getDb } from '#lib/server/db/index.js';
import { readRecent } from '#lib/server/db/log.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import { logRules } from '#lib/server/rules.js';
import { readSession } from '#lib/server/session.js';
import type { PageServerLoad } from './$types';

/** One more than is shown: the one that is open has its own button. */
const RECENT = 5;

export const load: PageServerLoad = ({ url, untrack }) => {
	const db = getDb();
	const now = Date.now();
	const today = dayOf(now, getEnv().tz);
	const exercises = listExercises(db);
	const doable = new Set(
		exercises.filter(({ hidden, missing }) => !hidden && missing.length === 0).map(({ id }) => id)
	);
	return {
		...readHistory(db, { url, untrack }, today, now),
		/** The first day from which `entries` has everything until today. */
		since: weekOf(today)[0],
		session: readSession(db, today, exercises, getEnv().mediaDir),
		rules: logRules(db, today, now),
		recent: readRecent(db, Infinity)
			.filter(({ exerciseId }) => doable.has(exerciseId))
			.slice(0, RECENT)
	};
};
