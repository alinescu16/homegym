import type { ExerciseSummary, LogType } from './exercise.js';
import { formatClock } from './format.js';
import { openEntry, type EntryWithSets } from './log.js';
import { durationText } from './log-text.js';
import { dayCounts } from './rules.js';

/** An exercise of a plan; an exercise is in it at most once. */
export type PlanItem = {
	id: string;
	exerciseId: string;
	sets: number;
	/** Reps, or seconds for `time`, `weight_time` and `walk`. */
	targetLow: number;
	targetHigh: number;
	weightG: number | null;
};

/** For a day, or with a name: a favourite, which is only ever copied. */
export type PlanInput = {
	day: string | null;
	name: string | null;
	/** Null: no limit. */
	minutes: number | null;
	items: PlanItem[];
};

export type Plan = PlanInput & { id: string; createdAt: number; updatedAt: number };

export const MINUTES = [20, 40, 60, 90] as const;
/** Of a new plan, and what a session is thought out for when there is no limit. */
export const FIRST_MINUTES = 60;
export const MAX_ITEMS = 20;
export const MAX_NAME = 40;
/** The most reps a target can ask for. */
export const MAX_REPS_TARGET = 40;

export function newPlan(day: string): PlanInput {
	return { day, name: null, minutes: FIRST_MINUTES, items: [] };
}

export function newItem(
	id: string,
	exercise: Pick<ExerciseSummary, 'id' | 'sets' | 'targetLow' | 'targetHigh'>,
	weightG: number | null
): PlanItem {
	const { id: exerciseId, sets, targetLow, targetHigh } = exercise;
	return { id, exerciseId, sets, targetLow, targetHigh, weightG };
}

/** So many places up or down, at most to an end. */
export function moveItem(items: PlanItem[], id: string, by: number): PlanItem[] {
	const from = items.findIndex((item) => item.id === id);
	const to = Math.min(Math.max(from + by, 0), items.length - 1);
	if (from === -1 || to === from) return items;
	return items.toSpliced(from, 1).toSpliced(to, 0, items[from]);
}

export type ItemProgress = { logged: number; done: boolean };

/**
 * From the live entries of the day with its exercise, wherever they were started. It is done with
 * its sets, or once the user said so; an entry that ended by itself leaves it half done.
 */
export function itemProgress(
	{ exerciseId, sets }: Pick<PlanItem, 'exerciseId' | 'sets'>,
	entries: EntryWithSets[]
): ItemProgress {
	const own = entries.filter((entry) => entry.exerciseId === exerciseId);
	const count = (entries: EntryWithSets[]) =>
		dayCounts(entries).reduce((sum, { sets }) => sum + sets, 0);
	const logged = count(own);
	return { logged, done: logged >= sets || own.some((e) => e.closedByHand && count([e]) > 0) };
}

/** The first half done or untouched; `exceptId` is the one just being finished. */
export function nextItem(
	items: PlanItem[],
	entries: EntryWithSets[],
	exceptId?: string
): PlanItem | null {
	return items.find((item) => item.id !== exceptId && !itemProgress(item, entries).done) ?? null;
}

/** The one whose entry is going on. */
export function itemUnderWay(items: PlanItem[], entries: EntryWithSets[]): PlanItem | null {
	const open = openEntry(entries);
	return items.find(({ exerciseId }) => exerciseId === open?.exerciseId) ?? null;
}

/** Where "Continuă" leads: to the one under way if it is below its sets, else to the next one. */
export function itemToContinue(items: PlanItem[], entries: EntryWithSets[]): PlanItem | null {
	const underWay = itemUnderWay(items, entries);
	return underWay && itemProgress(underWay, entries).logged < underWay.sets
		? underWay
		: nextItem(items, entries);
}

/** Something of the plan was started. */
export function isBegun(items: PlanItem[], entries: EntryWithSets[]): boolean {
	return (
		itemUnderWay(items, entries) !== null ||
		items.some((item) => itemProgress(item, entries).logged > 0)
	);
}

/** For another plan. `suggested`: today's weights by exercise id, which win over the stored ones. */
export function copyItems(
	items: PlanItem[],
	newId: () => string,
	suggested: Record<string, number>
): PlanItem[] {
	return items.map((item) => ({
		...item,
		id: newId(),
		weightG: suggested[item.exerciseId] ?? item.weightG
	}));
}

/** The lowest and highest choice of a wheel, its step, and how a value reads. */
const TARGETS: Record<
	LogType,
	{ from: number; to: number; step: number; label: (value: number) => string }
> = {
	weight_reps: { from: 1, to: MAX_REPS_TARGET, step: 1, label: String },
	reps: { from: 1, to: MAX_REPS_TARGET, step: 1, label: String },
	time: { from: 5, to: 600, step: 5, label: (seconds) => formatClock(seconds * 1000) },
	weight_time: { from: 5, to: 600, step: 5, label: (seconds) => formatClock(seconds * 1000) },
	walk: { from: 60, to: 240 * 60, step: 60, label: (seconds) => durationText(seconds * 1000) }
};

/** The choices for one end of a target; `keep` stays among them, whatever its value. */
export function targetOptions(
	logType: LogType,
	keep: number[]
): { value: string; label: string }[] {
	const { from, to, step, label } = TARGETS[logType];
	const values = new Set(keep);
	for (let value = from; value <= to; value += step) values.add(value);
	return [...values]
		.sort((a, b) => a - b)
		.map((value) => ({ value: String(value), label: label(value) }));
}
