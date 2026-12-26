import type { DatabaseSync } from 'node:sqlite';
import type { SessionData } from '../client/session.svelte.js';
import type { ExerciseSummary } from '../domain/exercise.js';
import { isBarCounted, type Load } from '../domain/plates.js';
import { getBars } from './db/equipment.js';
import { readPlan } from './db/plans.js';
import { withMedia } from './media.js';
import { weightsByLoad } from './rules.js';

/** The session of `today` with what only its own exercises need. */
export function readSession(
	db: DatabaseSync,
	today: string,
	exercises: ExerciseSummary[],
	mediaDir: string | undefined
): SessionData {
	const plan = readPlan(db, today);
	const ids = new Set(plan?.items.map(({ exerciseId }) => exerciseId));
	const library = withMedia(
		exercises.filter(({ id }) => ids.has(id)),
		mediaDir
	);
	const all = weightsByLoad(db);
	const loads = new Set(library.map(({ load }) => load));
	return {
		plan,
		today,
		library,
		weights: Object.fromEntries([...loads].map((load) => [load, all[load]])),
		barCounted: barsCounted(db)
	};
}

export function barsCounted(db: DatabaseSync): Record<Load, boolean> {
	const bars = getBars(db);
	const loads = Object.keys(weightsByLoad(db)) as Load[];
	return Object.fromEntries(loads.map((load) => [load, isBarCounted(load, bars)])) as Record<
		Load,
		boolean
	>;
}
