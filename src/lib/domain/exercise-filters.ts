import { isEquipmentId, type EquipmentId } from './equipment.js';
import {
	LEVELS,
	MUSCLE_LABELS,
	MUSCLES,
	type ExerciseSummary,
	type Level,
	type Muscle
} from './exercise.js';

export type ExerciseFilters = {
	q: string;
	muscle: Muscle | null;
	gear: EquipmentId | 'none' | null;
	level: Level | null;
	doableOnly: boolean;
	hiddenOnly: boolean;
};

export const DEFAULT_FILTERS: ExerciseFilters = {
	q: '',
	muscle: null,
	gear: null,
	level: null,
	doableOnly: true,
	hiddenOnly: false
};

/** Lower case, without diacritics, and one space for anything between words. */
export function normalize(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** Unknown values count as absent. */
export function filtersFromParams(params: Pick<URLSearchParams, 'get'>): ExerciseFilters {
	const gear = params.get('echipament') ?? '';
	return {
		q: params.get('q') ?? '',
		muscle: MUSCLES.find((muscle) => muscle === params.get('muschi')) ?? null,
		gear: gear === 'none' || isEquipmentId(gear) ? gear : null,
		level: LEVELS.find((level) => String(level) === params.get('nivel')) ?? null,
		doableOnly: params.get('toate') !== '1',
		hiddenOnly: params.get('ascunse') === '1'
	};
}

/** `''` for the defaults, else `?…` with only what differs from them. */
export function filtersToQuery(filters: ExerciseFilters): string {
	const params = new URLSearchParams();
	if (filters.q.trim()) params.set('q', filters.q);
	if (filters.muscle) params.set('muschi', filters.muscle);
	if (filters.gear) params.set('echipament', filters.gear);
	if (filters.level) params.set('nivel', String(filters.level));
	if (!filters.doableOnly) params.set('toate', '1');
	if (filters.hiddenOnly) params.set('ascunse', '1');
	const query = params.toString();
	return query && `?${query}`;
}

/** By name; with a search, those found by their name come first. */
export function filterExercises(
	exercises: ExerciseSummary[],
	filters: ExerciseFilters
): ExerciseSummary[] {
	const words = normalize(filters.q).split(' ').filter(Boolean);
	return exercises
		.filter((exercise) => passes(exercise, filters))
		.map((exercise) => ({ exercise, rank: searchRank(exercise, words) }))
		.filter(({ rank }) => rank !== null)
		.sort((a, b) => a.rank! - b.rank! || a.exercise.name.localeCompare(b.exercise.name, 'en'))
		.map(({ exercise }) => exercise);
}

function passes(exercise: ExerciseSummary, filters: ExerciseFilters): boolean {
	const { muscle, gear, level, doableOnly, hiddenOnly } = filters;
	if (exercise.hidden !== hiddenOnly) return false;
	// A hidden exercise can always be found among the hidden ones.
	if (doableOnly && !hiddenOnly && exercise.missing.length > 0) return false;
	if (muscle && !exercise.mainMuscles.includes(muscle)) return false;
	if (level && exercise.level !== level) return false;
	if (gear === 'none') return exercise.gear.length === 0;
	// The landmine has its own choice, though it needs the bar too.
	if (gear === 'bar' && exercise.gear.includes('landmine')) return false;
	return !gear || exercise.gear.includes(gear);
}

/** 0: every word is in the name; 1: some only in a main muscle; null: not found. */
function searchRank(exercise: ExerciseSummary, words: string[]): 0 | 1 | null {
	const contains = (text: string) => {
		const normal = normalize(text);
		const joined = normal.replaceAll(' ', '');
		return (word: string) => normal.includes(word) || joined.includes(word);
	};
	const inName = contains(exercise.name);
	if (words.every(inName)) return 0;
	const inMuscles = exercise.mainMuscles.map((muscle) => contains(MUSCLE_LABELS[muscle]));
	return words.every((word) => inName(word) || inMuscles.some((has) => has(word))) ? 1 : null;
}
