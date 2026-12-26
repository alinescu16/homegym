import type { Allowed } from './advice.js';
import type { ExerciseSummary } from './exercise.js';
import type { PlanItem } from './plan.js';

/** Made-up exercises for the tests of advice. */
export function made(id: string, fields: Partial<ExerciseSummary> = {}): ExerciseSummary {
	return {
		id,
		name: id[0].toUpperCase() + id.slice(1),
		styles: [],
		gear: [],
		area: '',
		level: 1,
		logType: 'weight_reps',
		load: 'barbell',
		eachSide: false,
		sets: 3,
		targetLow: 8,
		targetHigh: 10,
		mainMuscles: ['chest'],
		helpMuscles: [],
		pattern: 'push',
		heavy: false,
		explosive: false,
		countsSets: true,
		replaces: [],
		hidden: false,
		restS: 90,
		defaultRestS: 90,
		missing: [],
		use: 'use',
		...fields
	};
}

const STEPS = Array.from({ length: 20 }, (_, index) => 15_000 + index * 5000);

export function allow(
	exercise: ExerciseSummary,
	suggestedG: number | null = null,
	weights: number[] = suggestedG === null ? [] : STEPS
): Allowed {
	return { exercise, suggestedG, weights };
}

export const planned = (exerciseId: string, fields: Partial<PlanItem> = {}): PlanItem => ({
	id: `item-${exerciseId}`,
	exerciseId,
	sets: 3,
	targetLow: 8,
	targetHigh: 10,
	weightG: null,
	...fields
});
