import type { ExerciseSummary } from './exercise.js';
import type { EntryWithSets } from './log.js';
import { itemProgress, type ItemProgress, type PlanInput, type PlanItem } from './plan.js';
import type { Load } from './plates.js';
import { checkRules, dayCounts, type LogRules, type MusclesOf, type Warning } from './rules.js';

type Library = ReadonlyMap<string, ExerciseSummary>;

export type CheckedItem = PlanItem & ItemProgress & { exercise: ExerciseSummary };

/** The items with what was done of each; one whose exercise left the catalog isn't among them. */
export function planItems(
	items: PlanItem[],
	library: Library,
	entries: EntryWithSets[]
): CheckedItem[] {
	return items.flatMap((item) => {
		const exercise = library.get(item.exerciseId);
		return exercise ? [{ ...item, exercise, ...itemProgress(item, entries) }] : [];
	});
}

/** What each exercise works; nothing when its sets aren't counted. */
export const musclesIn =
	(library: Library): MusclesOf =>
	(id) => {
		const exercise = library.get(id);
		if (!exercise) return undefined;
		const { countsSets, mainMuscles, helpMuscles } = exercise;
		return countsSets ? { main: mainMuscles, help: helpMuscles } : { main: [], help: [] };
	};

/** What the rules say of the plan of `today`; `entries` are those of that day. */
export function checkPlan(
	{ minutes, items }: PlanInput,
	{
		today,
		entries,
		rules,
		library,
		weights
	}: {
		today: string;
		entries: EntryWithSets[];
		rules: LogRules;
		library: Library;
		/** In grams. */
		weights: Record<Load, number[]>;
	}
): Warning[] {
	return checkRules({
		today,
		days: [...rules.before, { day: today, counts: dayCounts(entries) }],
		firstDay: rules.firstDay,
		limits: rules.limits,
		quietWeek: rules.quietWeek,
		musclesOf: musclesIn(library),
		patternOf: (id) => library.get(id)?.pattern,
		plan: { minutes, items: planItems(items, library, entries), weights }
	});
}
