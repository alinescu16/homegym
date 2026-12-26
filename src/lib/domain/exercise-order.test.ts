import { expect, test } from 'vitest';
import type { EquipmentId } from './equipment.js';
import { MUSCLES, type ExerciseSummary } from './exercise.js';
import { DEFAULT_FILTERS } from './exercise-filters.js';
import {
	EXERCISE_ORDERS,
	groupExercises,
	listQuery,
	tellingGear,
	toOrder,
	type ExerciseGroup
} from './exercise-order.js';
import base from '../../../data/exercises.base.json' with { type: 'json' };
import app from '../../../data/exercises.app.json' with { type: 'json' };

const all = Object.entries(app).map(([id, { mainMuscles }]) => {
	const { name, gear, level } = (base as Record<string, object>)[id] as ExerciseSummary;
	return { id, name, gear, level, mainMuscles } as ExerciseSummary;
});
const ids = (groups: ExerciseGroup[]) =>
	groups.flatMap(({ exercises }) => exercises.map(({ id }) => id));
const find = (groups: ExerciseGroup[], id: string) =>
	groups.find(({ exercises }) => exercises.some((exercise) => exercise.id === id))?.label;

test.each(EXERCISE_ORDERS)('by %s each exercise is there once', (order) => {
	expect(all.length).toBeGreaterThan(150);
	for (const options of [{}, { isSearch: true }]) {
		const found = ids(groupExercises(all, order, options));
		expect(found).toHaveLength(all.length);
		expect(new Set(found).size).toBe(all.length);
	}
	expect(groupExercises([], order)).toEqual([]);
});

test('by equipment, under the piece that tells the most', () => {
	const groups = groupExercises(all, 'echipament');
	expect(groups.slice(0, 5).map(({ label }) => label)).toEqual([
		'Fără echipament',
		'Bară olimpică',
		'Bară Z',
		'Landmine',
		'Gantere'
	]);
	expect(find(groups, 'vrow')).toBe('Landmine');
	expect(find(groups, 'bench')).toBe('Bară olimpică');
	expect(find(groups, 'squat')).toBe('Bară olimpică');
	expect(find(groups, 'dbbench')).toBe('Gantere');
	expect(find(groups, 'pushup')).toBe('Bancă');
	expect(find(groups, 'split')).toBe('Fără echipament');
	const names = groups[0].exercises.map(({ name }) => name);
	expect(names).toEqual(names.toSorted(new Intl.Collator('ro').compare));
	expect(tellingGear(['bench', 'rack'] as EquipmentId[])).toBe('bench');
});

test('from easy to hard, and by name alone', () => {
	expect(groupExercises(all, 'dificultate').map(({ label }) => label)).toEqual([
		'Pentru început',
		'Mediu',
		'Avansat'
	]);
	const [list, ...others] = groupExercises(all, 'nume', { isSearch: true });
	expect(others).toEqual([]);
	expect(list.label).toBeNull();
	const names = list.exercises.map(({ name }) => name);
	expect(names).toEqual(names.toSorted(new Intl.Collator('ro').compare));
});

test('by muscle: one group for the one filtered by, and a search in its own order', () => {
	const trained = MUSCLES.filter((one) => all.some((e) => e.mainMuscles.includes(one)));
	expect(groupExercises(all, 'muschi')).toHaveLength(trained.length);
	const chest = all.filter(({ mainMuscles }) => mainMuscles.includes('chest'));
	const groups = groupExercises(chest, 'muschi', { muscle: 'chest' });
	expect(groups.map(({ label }) => label)).toEqual(['Piept']);
	expect(ids(groups)).toHaveLength(chest.length);
	const found = [all[5], all[2], all[9]];
	expect(groupExercises(found, 'muschi', { isSearch: true })[0].exercises).toEqual(found);
});

test('in the address, beside the filters', () => {
	expect(listQuery(DEFAULT_FILTERS, 'muschi')).toBe('');
	expect(listQuery(DEFAULT_FILTERS, 'nume')).toBe('?sortare=nume');
	expect(listQuery({ ...DEFAULT_FILTERS, level: 2 }, 'echipament')).toBe(
		'?nivel=2&sortare=echipament'
	);
	expect(toOrder('dificultate')).toBe('dificultate');
	expect(toOrder('altceva')).toBeNull();
	expect(toOrder(null)).toBeNull();
});
