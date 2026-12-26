import type { LogType } from './exercise.js';
import { countText, formatClock, formatKg } from './format.js';
import { liveSets, type EntryWithSets, type LogSet } from './log.js';

/**
 * What a record is made of. `weight_reps`: the heaviest weight and the most reps at it, null when
 * nobody counted them; `reps`: the reps; `time`: the duration; `weight_time`: that and the weight.
 */
export type Best = { weightG: number | null; reps: number | null; durationMs: number | null };

/** Of an exercise, by whether the bar was in the weight. */
export type RecordRow = {
	exerciseId: string;
	logType: LogType;
	barCounted: boolean;
	best: Best;
};

const NONE: Best = { weightG: null, reps: null, durationMs: null };

/** What one set is worth, or null when it can't be a record. */
function worth(logType: LogType, set: LogSet): Best | null {
	const { startedAt, stoppedAt, weightG, reps, toFailure, durationMs } = set;
	if (startedAt !== null && stoppedAt === null) return null;
	switch (logType) {
		case 'weight_reps':
			return weightG === null || (reps === null && !toFailure) ? null : { ...NONE, weightG, reps };
		case 'reps':
			return reps === null ? null : { ...NONE, reps };
		case 'time':
			return durationMs === null ? null : { ...NONE, durationMs };
		case 'weight_time':
			return durationMs === null ? null : { ...NONE, weightG, durationMs };
		case 'walk':
			return null;
	}
}

/** Above zero when `a` is more than `b`; what isn't known is less than anything. */
function compare(a: Best, b: Best): number {
	for (const key of ['weightG', 'reps', 'durationMs'] as const) {
		const difference = (a[key] ?? -1) - (b[key] ?? -1);
		if (difference !== 0) return difference;
	}
	return 0;
}

/** A longer time with no less weight, or more weight for at least half the time. */
export function outlasts(a: Best, b: Best): boolean {
	const [weight, time] = [(a.weightG ?? 0) - (b.weightG ?? 0), a.durationMs ?? 0];
	const other = b.durationMs ?? 0;
	return weight > 0 ? time >= other / 2 : weight === 0 && time > other;
}

/** The best so far, once `next` was done too. */
function advance(logType: LogType, best: Best | null, next: Best | null): Best | null {
	if (!best || !next) return best ?? next;
	return (logType === 'weight_time' ? outlasts(next, best) : compare(next, best) > 0) ? next : best;
}

/**
 * Of sets in the order in which they were done, which matters for `weight_time`: its record stands
 * until a set beats it. Null when nothing counts, and always for a walk.
 */
export function bestOf(logType: LogType, sets: LogSet[]): Best | null {
	return sets
		.filter(({ deletedAt }) => deletedAt === null)
		.map((set) => worth(logType, set))
		.reduce((best, next) => advance(logType, best, next), null);
}

/** `b` is the later one. */
export function mergeBest(logType: LogType, a: Best | null, b: Best | null): Best | null {
	return logType === 'walk' ? null : advance(logType, a, b);
}

/** Strictly more; where nobody counted the reps, there are none to beat. */
export function beats(logType: LogType, set: LogSet, best: Best): boolean {
	const own = worth(logType, set);
	if (!own) return false;
	if (logType === 'weight_time') return outlasts(own, best);
	if (logType === 'weight_reps' && own.weightG === best.weightG && best.reps === null) return false;
	return compare(own, best) > 0;
}

/** The id of the best set, if it beats `best`; without a `best` there is nothing to beat. */
export function recordSet(entry: EntryWithSets | null, best: Best | null): string | null {
	if (!entry || !best) return null;
	const { logType, sets } = entry;
	let record: string | null = null;
	let known: Best | null = best;
	for (const set of liveSets(sets)) {
		// Each beats the one before, so the last is the best.
		if (known && beats(logType, set, known)) record = set.id;
		known = advance(logType, known, worth(logType, set));
	}
	return record;
}

/** "60 kg × 8", "60 kg fără bară", "15 repetări", "1:30", "1:30 cu 10 kg" */
export function bestText(
	logType: LogType,
	{ weightG, reps, durationMs }: Best,
	barCounted: boolean
): string {
	const bar = barCounted ? '' : ' fără bară';
	if (logType === 'weight_reps') {
		const weight = `${formatKg(weightG ?? 0)}${bar}`;
		return reps === null ? weight : `${weight} × ${reps}`;
	}
	if (logType === 'reps') return countText(reps ?? 0, 'repetare', 'repetări');
	const time = formatClock(durationMs ?? 0);
	if (logType !== 'weight_time') return time;
	return `${time}${weightG === null ? '' : ` cu ${formatKg(weightG)}`}${bar}`;
}
