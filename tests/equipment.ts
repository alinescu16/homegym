import type { DatabaseSync } from 'node:sqlite';

/**
 * What the tests own, instead of the little that a new database starts with: one of almost
 * everything, some of it rarely used, so that each kind of exercise can be done.
 */
export function giveEquipment(db: DatabaseSync): void {
	db.exec(`BEGIN;
		UPDATE equipment SET owned = id NOT IN ('rack', 'step', 'pack'),
			use = iif(id IN ('bands', 'clamps', 'roller', 'handles', 'rope'), 'rare', 'use');
		UPDATE bars SET weight_g = 15000 WHERE id = 'olympic';
		UPDATE bars SET weight_g = 7500 WHERE id = 'z';
		DELETE FROM plates;
		INSERT INTO plates (weight_g, count) VALUES
			(2500, 4), (5000, 4), (10000, 4), (15000, 2), (20000, 2);
		COMMIT`);
}
