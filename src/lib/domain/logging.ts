import {
	isStale,
	liveSets,
	type EntryWithSets,
	type LogPlan,
	type LogSet,
	type Pace
} from './log.js';
import { firstWeight, nearestAtMost, type BuildableWeight } from './plates.js';

export type LogState =
	| { kind: 'ready' | 'ended' | 'review' }
	| { kind: 'running' | 'stale'; set: LogSet }
	/** `stopped`: a walk, done in one go, so there is no rest after it. */
	| { kind: 'resting' | 'stopped'; after: LogSet };

/**
 * What the logging page shows. `lookedAt` is when the user opened it or came back
 * to it: a set gets stale only then, never while it is being done.
 */
export function logState(
	entry: EntryWithSets | null,
	page: { review: boolean; long: boolean; lookedAt: number; skippedId: string | null }
): LogState {
	const sets = liveSets(entry?.sets ?? []);
	const last = sets.at(-1);
	if (!entry || !last) return { kind: 'ready' };
	const running = sets.findLast((set) => set.startedAt !== null && set.stoppedAt === null);
	if (running) {
		return { kind: isStale(running, page.long, page.lookedAt) ? 'stale' : 'running', set: running };
	}
	if (entry.finishedAt !== null) return { kind: page.review ? 'review' : 'ended' };
	if (last.stoppedAt !== null && entry.logType === 'walk') return { kind: 'stopped', after: last };
	if (last.stoppedAt === null || last.id === page.skippedId) return { kind: 'ready' };
	return { kind: 'resting', after: last };
}

/**
 * When a set begun or written at `at` starts or is created. After every time that is known,
 * else a set from a device whose clock runs a little fast would prove that this one had
 * ended, or would come after it.
 */
export function startTime(entries: EntryWithSets[], at: number): number {
	const known = entries.flatMap(({ sets }) =>
		liveSets(sets).flatMap(({ startedAt, stoppedAt, createdAt }) => [
			startedAt ?? 0,
			stoppedAt ?? 0,
			createdAt
		])
	);
	return known.reduce((latest, time) => Math.max(latest, time + 1), at);
}

/** The sets the plan asked for were done; more are welcome, never expected. */
export function planDone(sets: LogSet[], plan: LogPlan | null): boolean {
	if (!plan) return false;
	const stopped = liveSets(sets).filter((set) => set.startedAt === null || set.stoppedAt !== null);
	return stopped.length >= plan.item.sets;
}

export const FAILURE = 'failure';
const MAX_REPS = 40;

export const REPS_OPTIONS: { value: string; label: string }[] = [
	{ value: FAILURE, label: 'to failure' },
	...Array.from({ length: MAX_REPS }, (_, index) => String(index + 1)).map((value) => ({
		value,
		label: value
	}))
];

/** The wheel's value for a set without reps, for example one stopped by another exercise. */
export const NO_REPS = 'none';

/** Where the reps wheel stands for a set that was saved. */
export function repsValue({ reps, toFailure }: LogSet): string {
	if (toFailure) return FAILURE;
	return reps === null ? NO_REPS : String(reps);
}

// In these three, `sets` are the ones before the set in question, and `last` those of last time.

/** Where the reps wheel opens. `suggested`: of the rules, which know what last time was worth. */
export function presetReps(
	sets: LogSet[],
	last: LogSet[],
	targetLow: number | null,
	suggested: number | null = null
): string {
	for (const set of [sets.at(-1), suggested === null ? last[sets.length] : undefined]) {
		if (set?.toFailure) return FAILURE;
		if (set?.reps != null) return String(Math.min(set.reps, MAX_REPS));
	}
	return String(Math.min(suggested ?? targetLow ?? 10, MAX_REPS));
}

/** Where the weight wheel opens, or null when nothing can be built. `prefer`: of the plan and of the rules. */
export function presetWeight(
	sets: LogSet[],
	last: LogSet[],
	weights: BuildableWeight[],
	prefer: { planned?: number | null; suggested?: number | null } = {}
): number | null {
	const grams =
		sets.at(-1)?.weightG ??
		prefer.planned ??
		prefer.suggested ??
		last[sets.length]?.weightG ??
		last.at(-1)?.weightG ??
		undefined;
	return (
		(grams === undefined ? firstWeight(weights) : nearestAtMost(weights, grams))?.weightG ?? null
	);
}

export function presetPace(sets: LogSet[], last: LogSet[]): Pace {
	return sets.at(-1)?.pace ?? last[sets.length]?.pace ?? last.at(-1)?.pace ?? 'easy';
}

/** What a value of the reps wheel means in a set. */
export function repsChanges(value: string): { reps: number | null; toFailure: boolean } {
	return value === FAILURE
		? { reps: null, toFailure: true }
		: { reps: Number(value), toFailure: false };
}

const SIGNAL_MS = 10_000;

/** True for the one tick `(before, now]` that holds the end; a phone woken later stays silent. */
export function restEnded(since: number, restS: number, before: number, now: number): boolean {
	const end = since + restS * 1000;
	return end > before && end <= now && now - end <= SIGNAL_MS;
}
