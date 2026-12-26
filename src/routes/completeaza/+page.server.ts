import { dayOf } from '#lib/domain/day.js';
import { isBarCounted, type Load } from '#lib/domain/plates.js';
import { readLatestAdvice } from '#lib/server/db/advice.js';
import { getBars } from '#lib/server/db/equipment.js';
import { getDb } from '#lib/server/db/index.js';
import { readDays } from '#lib/server/db/log.js';
import { readPlan } from '#lib/server/db/plans.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import { logRules, weightsByLoad } from '#lib/server/rules.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const db = getDb();
	const now = Date.now();
	const today = dayOf(now, getEnv().tz);
	const bars = getBars(db);
	const byLoad = Object.entries(weightsByLoad(db)) as [Load, { weightG: number }[]][];
	const weights = Object.fromEntries(
		byLoad.map(([load, list]) => [load, list.map(({ weightG }) => weightG)])
	) as Record<Load, number[]>;
	const barCounted = Object.fromEntries(
		byLoad.map(([load]) => [load, isBarCounted(load, bars)])
	) as Record<Load, boolean>;
	return {
		today,
		advice: readLatestAdvice(db, ['complete'], today),
		plan: readPlan(db, today),
		entries: readDays(db, today, today, now),
		rules: logRules(db, today, now),
		/** Not `exercises`: that is what every page has from the root. */
		library: listExercises(db),
		/** In grams. */
		weights,
		barCounted
	};
};
