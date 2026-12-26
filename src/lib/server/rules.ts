import type { DatabaseSync } from 'node:sqlite';
import { addDays, weekOf } from '../domain/day.js';
import type { ExerciseSummary } from '../domain/exercise.js';
import {
	buildableWeights,
	isBarCounted,
	LOADS,
	type BuildableWeight,
	type Load
} from '../domain/plates.js';
import { suggestNext, type Suggestion } from '../domain/progression.js';
import {
	dayCounts,
	DAYS_BEFORE,
	DEFAULT_LIMITS,
	type Limits,
	type LogRules
} from '../domain/rules.js';
import { getBars, getPlates } from './db/equipment.js';
import { readDays, readFirstDay, readLast, settleLog } from './db/log.js';
import { getSetting, setSetting } from './db/settings.js';

export { readLastSetAt as lastSetAt } from './db/log.js';

export function getLimits(db: DatabaseSync): Limits {
	return { ...DEFAULT_LIMITS, ...getSetting<Partial<Limits> | null>(db, 'limits', null) };
}

/** Not again this week: the warning of growing too fast was dismissed or followed. */
export function quietGrowth(db: DatabaseSync, today: string): void {
	setSetting(db, 'quietWeek', weekOf(today)[0]);
}

/** What the checks of `today` need beyond the entries of the day itself. */
export function logRules(db: DatabaseSync, today: string, now: number): LogRules {
	const entries = readDays(db, addDays(today, -DAYS_BEFORE), addDays(today, -1), now);
	const byDay = Map.groupBy(entries, ({ day }) => day);
	return {
		limits: getLimits(db),
		firstDay: readFirstDay(db),
		quietWeek: getSetting<string | null>(db, 'quietWeek', null),
		before: [...byDay]
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([day, own]) => ({ day, counts: dayCounts(own) }))
			.filter(({ counts }) => counts.length > 0)
	};
}

type Weights = Record<Load, BuildableWeight[]>;
const remembered = new WeakMap<DatabaseSync, { key: string; weights: Weights }>();

/**
 * The buildable weights of each load. With many discs one load takes up to a
 * second, so each is worked out when first asked for, and kept until the bars
 * or the discs change.
 */
export function weightsByLoad(db: DatabaseSync): Weights {
	const [bars, plates] = [getBars(db), getPlates(db)];
	const key = JSON.stringify([bars, plates]);
	const known = remembered.get(db);
	if (known?.key === key) return known.weights;
	const made: Partial<Weights> = {};
	const weights = {} as Weights;
	for (const load of LOADS) {
		Object.defineProperty(weights, load, {
			enumerable: true,
			get: () => (made[load] ??= buildableWeights(load, bars, plates))
		});
	}
	remembered.set(db, { key, weights });
	return weights;
}

/** Enough to find failed tries between times that say nothing. */
const HISTORY = 30;

/** What to lift next, by exercise id; only for what is done with weight and reps. */
export function suggestions(
	db: DatabaseSync,
	exercises: Pick<ExerciseSummary, 'id' | 'logType' | 'load' | 'targetLow' | 'targetHigh'>[],
	now: number,
	before?: { startedAt: number; exceptId: string }
): Map<string, Suggestion> {
	settleLog(db, now);
	const at = Math.min(now, before?.startedAt ?? now);
	const bars = getBars(db);
	const weights = weightsByLoad(db);
	return new Map(
		exercises.flatMap((exercise): [string, Suggestion][] => {
			if (exercise.logType !== 'weight_reps') return [];
			const history = readLast(db, exercise.id, {
				barCounted: isBarCounted(exercise.load, bars),
				before: before?.startedAt,
				exceptId: before?.exceptId,
				limit: HISTORY
			});
			const next = suggestNext(history, exercise, weights[exercise.load], at);
			return next ? [[exercise.id, next]] : [];
		})
	);
}
