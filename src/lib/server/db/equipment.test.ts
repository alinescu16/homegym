import { rmSync } from 'node:fs';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { EQUIPMENT_IDS } from '../../domain/equipment.js';
import {
	getBars,
	getEquipment,
	getPlates,
	removePlate,
	setBar,
	setEquipment,
	setPlate
} from './equipment.js';
import { openDatabase } from './migrate.js';
import { createTestDb } from './testing.js';

let db: DatabaseSync;
let dataDir: string;

beforeEach(() => {
	({ db, dataDir } = createTestDb());
});
afterEach(() => {
	if (db.isOpen) db.close();
	rmSync(dataDir, { recursive: true, force: true });
});

test('a new database holds an ordinary home gym', () => {
	const { db: fresh, close } = createTestDb({ asNew: true });
	try {
		const equipment = getEquipment(fresh);
		expect(EQUIPMENT_IDS.filter((id) => equipment[id].owned)).toEqual([
			'bar',
			'dumbbells',
			'plate',
			'bench'
		]);
		expect(EQUIPMENT_IDS.every((id) => equipment[id].use === 'use')).toBe(true);
		expect(getBars(fresh)).toEqual({
			olympic: { weightG: 20000, maxPerEndG: null },
			z: { weightG: null, maxPerEndG: null },
			dumbbell: { weightG: null, maxPerEndG: null }
		});
		expect(getPlates(fresh)).toEqual([
			{ weightG: 1250, count: 4 },
			{ weightG: 2500, count: 4 },
			{ weightG: 5000, count: 4 },
			{ weightG: 10000, count: 4 },
			{ weightG: 20000, count: 2 }
		]);
	} finally {
		close();
	}
});

test('a database from before keeps its own equipment', () => {
	const read = () => [getEquipment(db), getBars(db), getPlates(db)];
	const before = read();
	db.close();
	db = openDatabase(dataDir);
	expect(read()).toEqual(before);
	expect(getBars(db).olympic.weightG).toBe(15000);
});

test('it is filled only once', () => {
	for (const { weightG } of getPlates(db)) removePlate(db, weightG);
	setEquipment(db, 'bar', { owned: false });
	db.close();
	db = openDatabase(dataDir);
	expect(getPlates(db)).toEqual([]);
	expect(getEquipment(db).bar).toEqual({ owned: false, use: 'use' });
});

test('partial changes keep the rest', () => {
	expect(setEquipment(db, 'bar', { use: 'rare' })).toEqual({ owned: true, use: 'rare' });
	expect(setEquipment(db, 'bar', { owned: false })).toEqual({ owned: false, use: 'rare' });
	expect(getEquipment(db).bar).toEqual({ owned: false, use: 'rare' });

	expect(setBar(db, 'olympic', { maxPerEndG: 20000 })).toEqual({
		weightG: 15000,
		maxPerEndG: 20000
	});
	expect(setBar(db, 'olympic', { weightG: null })).toEqual({ weightG: null, maxPerEndG: 20000 });
	expect(getBars(db).olympic).toEqual({ weightG: null, maxPerEndG: 20000 });

	setPlate(db, { weightG: 1250, count: 2 });
	expect(setPlate(db, { weightG: 1250, count: 0 })).toEqual({ weightG: 1250, count: 0 });
	expect(getPlates(db)[0]).toEqual({ weightG: 1250, count: 0 });
	expect(getPlates(db)).toHaveLength(6);
});

test('missing rows read as not owned and not weighed, and can be written', () => {
	db.exec('DELETE FROM equipment; DELETE FROM bars');
	expect(EQUIPMENT_IDS.every((id) => !getEquipment(db)[id].owned)).toBe(true);
	expect(getBars(db).z).toEqual({ weightG: null, maxPerEndG: null });
	expect(setEquipment(db, 'rack', { owned: true })).toEqual({ owned: true, use: 'use' });
	expect(setBar(db, 'z', { weightG: 7000 })).toEqual({ weightG: 7000, maxPerEndG: null });
});
