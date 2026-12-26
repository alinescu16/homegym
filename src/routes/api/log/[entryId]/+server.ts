import { json } from '@sveltejs/kit';
import type { DatabaseSync } from 'node:sqlite';
import { dayOf } from '#lib/domain/day.js';
import type { EntryWithSets, LogPageData, LogPlan } from '#lib/domain/log.js';
import { nextItem } from '#lib/domain/plan.js';
import { isBarCounted } from '#lib/domain/plates.js';
import { getBars } from '#lib/server/db/equipment.js';
import { getDb } from '#lib/server/db/index.js';
import { isEntryDeleted, readDays, readEntry, readLast } from '#lib/server/db/log.js';
import { readPlan } from '#lib/server/db/plans.js';
import { readBest } from '#lib/server/db/progress.js';
import { getEnv } from '#lib/server/env.js';
import { apiError } from '#lib/server/http.js';
import { catalog, getExercise } from '#lib/server/library.js';
import { mediaFor } from '#lib/server/media.js';
import { lastSetAt, suggestions, weightsByLoad } from '#lib/server/rules.js';
import type { RequestHandler } from './$types';

/** Null when the exercise isn't in the plan of today, or the entry is of another day. */
function planOf(
	db: DatabaseSync,
	exerciseId: string,
	entry: EntryWithSets | null,
	now: number
): LogPlan | null {
	const today = dayOf(now, getEnv().tz);
	if (entry && entry.day !== today) return null;
	const items = readPlan(db, today)?.items ?? [];
	const index = items.findIndex((item) => item.exerciseId === exerciseId);
	if (index === -1) return null;
	const item = items[index];
	const entries = readDays(db, today, today, now);
	const next = nextItem(items, entries, item.id);
	return {
		item,
		position: index + 1,
		total: items.length,
		day: today,
		entries: entries.filter((other) => other.exerciseId === exerciseId),
		next: next && {
			id: next.id,
			exerciseId: next.exerciseId,
			name: catalog().get(next.exerciseId)!.name
		}
	};
}

export const GET: RequestHandler = ({ params: { entryId }, url }) => {
	const db = getDb();
	const now = Date.now();
	const entry = readEntry(db, entryId, now);
	const exerciseId = entry?.exerciseId ?? url.searchParams.get('exercise') ?? '';
	const exercise = getExercise(db, exerciseId) ?? null;
	// A deleted entry would swallow the sets of a page that offers to start one.
	const load = isEntryDeleted(db, entryId) ? undefined : (entry?.load ?? exercise?.load);
	if (!load) return apiError(404, 'Nu găsesc exercițiul acesta.');
	const barCounted = entry?.barCounted ?? isBarCounted(load, getBars(db));
	const [last = null] = readLast(db, exerciseId, {
		barCounted,
		before: entry?.startedAt,
		exceptId: entryId,
		limit: 1
	});
	const before = { startedAt: entry?.startedAt ?? Infinity, exceptId: entryId };
	const data: LogPageData = {
		entry,
		exercise,
		media: exercise && mediaFor(exercise.id, getEnv().mediaDir),
		last,
		best: readBest(db, exerciseId, {
			barCounted,
			before: entry?.startedAt ?? Number.MAX_SAFE_INTEGER,
			exceptId: entryId
		}),
		weights: weightsByLoad(db)[load],
		barCounted,
		suggestion: (exercise && suggestions(db, [exercise], now, before).get(exercise.id)) ?? null,
		lastSetAt: lastSetAt(db, now, entryId),
		plan: planOf(db, exerciseId, entry, now)
	};
	return json(data, { headers: { 'cache-control': 'no-store' } });
};
