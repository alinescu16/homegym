import type { DatabaseSync } from 'node:sqlite';
import app from '../../../data/exercises.app.json';
import base from '../../../data/exercises.base.json';
import ro from '../../../data/exercises.ro.json';
import { gearUse, missingGear, type Equipment } from '../domain/equipment.js';
import type { Exercise, ExerciseDetail, ExerciseSummary } from '../domain/exercise.js';
import { mergeLibrary } from '../domain/library.js';
import { getEquipment } from './db/equipment.js';
import { getPrefs, type ExercisePrefs } from './db/prefs.js';

let merged: ReadonlyMap<string, Exercise> | undefined;

/** Every usable exercise by id, in the order of the catalog; merged once. */
export function catalog(): ReadonlyMap<string, Exercise> {
	if (!merged) {
		const { exercises, problems } = mergeLibrary(base, app, ro);
		for (const problem of problems) console.warn(problem);
		merged = new Map(exercises.map((exercise) => [exercise.id, exercise]));
	}
	return merged;
}

export function listExercises(db: DatabaseSync): ExerciseSummary[] {
	const equipment = getEquipment(db);
	const prefs = getPrefs(db);
	return [...catalog().values()].map((exercise) =>
		summary(detail(exercise, equipment, prefs.get(exercise.id)))
	);
}

export function getExercise(db: DatabaseSync, id: string): ExerciseDetail | undefined {
	const exercise = catalog().get(id);
	return exercise && detail(exercise, getEquipment(db), getPrefs(db).get(id));
}

function detail(
	{ hiddenByDefault, ...exercise }: Exercise,
	equipment: Equipment,
	prefs: ExercisePrefs | undefined
): ExerciseDetail {
	return {
		...exercise,
		hidden: prefs?.hidden ?? hiddenByDefault,
		restS: prefs?.restS ?? exercise.restS,
		defaultRestS: exercise.restS,
		missing: missingGear(exercise.gear, equipment),
		use: gearUse(exercise.gear, equipment)
	};
}

/** Without the texts, which are most of the weight. */
function summary(exercise: ExerciseDetail): ExerciseSummary {
	// eslint-disable-next-line @typescript-eslint/no-unused-vars -- named to be left out
	const { dose, benefit, steps, easier, harder, textLang, easierId, harderId, ...rest } = exercise;
	return rest;
}
