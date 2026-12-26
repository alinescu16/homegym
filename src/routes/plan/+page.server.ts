import type { Advice } from '#lib/domain/advice.js';
import { dayOf } from '#lib/domain/day.js';
import type { ExerciseSummary } from '#lib/domain/exercise.js';
import type { EntryWithSets } from '#lib/domain/log.js';
import type { Plan } from '#lib/domain/plan.js';
import type { BuildableWeight, Load } from '#lib/domain/plates.js';
import type { LogRules } from '#lib/domain/rules.js';
import { usesClaude } from '#lib/server/advice/runner.js';
import { readLatestAdvice } from '#lib/server/db/advice.js';
import { getDb } from '#lib/server/db/index.js';
import { readDays } from '#lib/server/db/log.js';
import { readFavourites, readPlan } from '#lib/server/db/plans.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import { logRules, weightsByLoad } from '#lib/server/rules.js';
import { withMedia } from '#lib/server/media.js';
import { barsCounted } from '#lib/server/session.js';
import type { PageServerLoad } from './$types';

type PlanPageData = {
	today: string;
	plan: Plan | null;
	/** Of today. */
	entries: EntryWithSets[];
	rules: LogRules;
	/** Not `exercises`: that is what every page has from the root. */
	library: ExerciseSummary[];
	weights: Record<Load, BuildableWeight[]>;
	barCounted: Record<Load, boolean>;
	/** How many there are. */
	favourites: number;
	/** An opinion on the plan or a whole session, whichever was asked for last. */
	advice: Advice | null;
	useClaude: boolean;
};

export const load: PageServerLoad = (): PlanPageData => {
	const db = getDb();
	const now = Date.now();
	const today = dayOf(now, getEnv().tz);
	return {
		today,
		plan: readPlan(db, today),
		entries: readDays(db, today, today, now),
		rules: logRules(db, today, now),
		library: withMedia(listExercises(db), getEnv().mediaDir),
		weights: weightsByLoad(db),
		favourites: readFavourites(db).length,
		advice: readLatestAdvice(db, ['review', 'session'], today),
		useClaude: usesClaude(db),
		barCounted: barsCounted(db)
	};
};
