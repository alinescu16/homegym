import { EQUIPMENT_IDS, EQUIPMENT_LABELS, type EquipmentId } from './equipment.js';
import {
	LEVEL_LABELS,
	LEVELS,
	MUSCLE_LABELS,
	MUSCLES,
	type ExerciseSummary,
	type Muscle
} from './exercise.js';
import { filtersToQuery, type ExerciseFilters } from './exercise-filters.js';

/** How the list of exercises is sorted. Not a filter: clearing those leaves it as it is. */
export const EXERCISE_ORDERS = ['muschi', 'echipament', 'dificultate', 'nume'] as const;
export type ExerciseOrder = (typeof EXERCISE_ORDERS)[number];

export const DEFAULT_ORDER: ExerciseOrder = 'muschi';

export const ORDER_LABELS: Record<ExerciseOrder, string> = {
	muschi: 'Mușchi',
	echipament: 'Echipament',
	dificultate: 'Dificultate',
	nume: 'Nume'
};

export const toOrder = (value: string | null | undefined): ExerciseOrder | null =>
	EXERCISE_ORDERS.find((order) => order === value) ?? null;

/** The address of the list: the filters, and the order unless it is the default. */
export function listQuery(filters: ExerciseFilters, order: ExerciseOrder): string {
	const params = new URLSearchParams(filtersToQuery(filters));
	if (order !== DEFAULT_ORDER) params.set('sortare', order);
	return params.size ? `?${params}` : '';
}

/** What is lifted or held tells more than what it lies on; the landmine more than its bar. */
const TELLING: EquipmentId[] = [
	'landmine',
	'zbar',
	'bar',
	'dumbbells',
	'neckstrap',
	'wristroller',
	'plate',
	'vhandle',
	'trx',
	'bands',
	'clamps',
	'roller',
	'handles',
	'rope',
	'pack',
	'bench',
	'rack',
	'step'
];

/** The piece an exercise is sorted by; null without any. */
export const tellingGear = (gear: EquipmentId[]): EquipmentId | null =>
	TELLING.find((id) => gear.includes(id)) ?? null;

export type ExerciseGroup = {
	key: string;
	/** Null for the one list without headings. */
	label: string | null;
	exercises: ExerciseSummary[];
};

const names = new Intl.Collator('ro');

/**
 * What the filters found, each exercise in one group. `muscle` is the one filtered by: all belong
 * to it. A search sorted by muscles stays one list, with the best matches first.
 */
export function groupExercises(
	found: ExerciseSummary[],
	order: ExerciseOrder,
	{ muscle, isSearch = false }: { muscle?: Muscle | null; isSearch?: boolean } = {}
): ExerciseGroup[] {
	if (found.length === 0) return [];
	if (order === 'muschi' && isSearch) return [{ key: 'gasite', label: null, exercises: found }];
	const sorted = found.toSorted((a, b) => names.compare(a.name, b.name));
	if (order === 'nume') return [{ key: 'nume', label: null, exercises: sorted }];

	const group = (key: string, label: string, has: (exercise: ExerciseSummary) => boolean) => ({
		key,
		label,
		exercises: sorted.filter(has)
	});
	const groups =
		order === 'muschi'
			? MUSCLES.map((one) =>
					group(one, MUSCLE_LABELS[one], (e) => (muscle ?? e.mainMuscles[0]) === one)
				)
			: order === 'echipament'
				? [
						group('none', 'Fără echipament', ({ gear }) => tellingGear(gear) === null),
						...EQUIPMENT_IDS.map((id) =>
							group(id, EQUIPMENT_LABELS[id], ({ gear }) => tellingGear(gear) === id)
						)
					]
				: LEVELS.map((one) => group(`nivel-${one}`, LEVEL_LABELS[one], (e) => e.level === one));
	return groups.filter(({ exercises }) => exercises.length > 0);
}
