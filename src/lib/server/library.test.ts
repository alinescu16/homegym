import { afterEach, beforeEach, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { isSuggestable } from '../domain/exercise.js';
import { setEquipment } from './db/equipment.js';
import { getPrefs, setPrefs } from './db/prefs.js';
import { createTestDb } from './db/testing.js';
import { catalog, getExercise, listExercises } from './library.js';

let db: DatabaseSync;
let close: () => void;

beforeEach(() => ({ db, close } = createTestDb()));
afterEach(() => close());

const find = (id: string) => listExercises(db).find((exercise) => exercise.id === id)!;

test('the catalog is merged once, in its order', () => {
	expect(catalog()).toBe(catalog());
	expect(catalog().size).toBe(215);
	expect(listExercises(db).map(({ id }) => id)).toEqual([...catalog().keys()]);
});

test('what is missing follows the equipment', () => {
	expect(find('squat').missing).toEqual(['rack']);
	expect(find('vrow').missing).toEqual([]);
	setEquipment(db, 'vhandle', { owned: false });
	expect(find('vrow').missing).toEqual(['vhandle']);
	expect(getExercise(db, 'vrow')?.missing).toEqual(['vhandle']);
});

test('gear used never makes an exercise findable, not suggestable', () => {
	expect(isSuggestable(find('trxrow'))).toBe(true);
	setEquipment(db, 'trx', { use: 'never' });
	expect(find('trxrow')).toMatchObject({ use: 'never', missing: [], hidden: false });
	expect(isSuggestable(find('trxrow'))).toBe(false);
});

test('hiding starts from the catalog and follows the preference', () => {
	expect(find('calf').hidden).toBe(true);
	expect(setPrefs(db, 'calf', { hidden: false })).toEqual({ hidden: false, restS: null });
	expect(find('calf').hidden).toBe(false);
	setPrefs(db, 'calf', { hidden: null });
	expect(find('calf').hidden).toBe(true);
	expect(find('goblet').hidden).toBe(false);
});

test('rest is the preference, or the default again', () => {
	expect(find('goblet')).toMatchObject({ restS: 90, defaultRestS: 90 });
	setPrefs(db, 'goblet', { hidden: true });
	expect(setPrefs(db, 'goblet', { restS: 150 })).toEqual({ hidden: true, restS: 150 });
	expect(getExercise(db, 'goblet')).toMatchObject({ restS: 150, defaultRestS: 90, hidden: true });
	expect(setPrefs(db, 'goblet', { restS: null })).toEqual({ hidden: true, restS: null });
	expect(find('goblet')).toMatchObject({ restS: 90, hidden: true });
});

test('the texts come only with one exercise', () => {
	for (const exercise of listExercises(db)) {
		for (const field of ['steps', 'benefit', 'dose', 'easier', 'hiddenByDefault']) {
			expect(exercise).not.toHaveProperty(field);
		}
	}
	expect(getExercise(db, 'squat')).toMatchObject({ easierId: 'goblet', textLang: 'ro' });
	expect(getExercise(db, 'squat')?.steps).toHaveLength(3);
	expect(getExercise(db, 'squat')).not.toHaveProperty('hiddenByDefault');
});

test('unknown ids change nothing', () => {
	setPrefs(db, 'ghost', { hidden: false });
	expect(getPrefs(db).size).toBe(1);
	expect(listExercises(db)).toHaveLength(215);
	expect(getExercise(db, 'ghost')).toBeUndefined();
	expect(getExercise(db, 'constructor')).toBeUndefined();
});
