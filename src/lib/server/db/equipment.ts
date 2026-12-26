import type { DatabaseSync } from 'node:sqlite';
import {
	EQUIPMENT_IDS,
	type Equipment,
	type EquipmentId,
	type Use
} from '../../domain/equipment.js';
import type { BarId, Bars, Plate } from '../../domain/plates.js';

type Bar = Bars[BarId];

/** A piece without a row is not owned. */
export function getEquipment(db: DatabaseSync): Equipment {
	const rows = db.prepare('SELECT id, owned, use FROM equipment').all();
	const stored = new Map(rows.map((row) => [row.id, row]));
	return Object.fromEntries(
		EQUIPMENT_IDS.map((id) => {
			const row = stored.get(id);
			return [id, { owned: row?.owned === 1, use: (row?.use ?? 'use') as Use }];
		})
	) as Equipment;
}

export function setEquipment(
	db: DatabaseSync,
	id: EquipmentId,
	change: { owned?: boolean | undefined; use?: Use | undefined }
): { owned: boolean; use: Use } {
	const stored = getEquipment(db)[id];
	const next = { owned: change.owned ?? stored.owned, use: change.use ?? stored.use };
	db.prepare(
		`INSERT INTO equipment (id, owned, use) VALUES (?, ?, ?)
		 ON CONFLICT (id) DO UPDATE SET owned = excluded.owned, use = excluded.use`
	).run(id, next.owned ? 1 : 0, next.use);
	return next;
}

/** A bar without a row is not weighed. */
export function getBars(db: DatabaseSync): Bars {
	const bars: Bars = {
		olympic: { weightG: null, maxPerEndG: null },
		z: { weightG: null, maxPerEndG: null },
		dumbbell: { weightG: null, maxPerEndG: null }
	};
	for (const row of db.prepare('SELECT id, weight_g, max_per_end_g FROM bars').all()) {
		if (!Object.hasOwn(bars, String(row.id))) continue;
		bars[row.id as BarId] = {
			weightG: row.weight_g as number | null,
			maxPerEndG: row.max_per_end_g as number | null
		};
	}
	return bars;
}

/** `null` clears a value; a field left out keeps the stored one. */
export function setBar(
	db: DatabaseSync,
	id: BarId,
	change: { [Field in keyof Bar]?: Bar[Field] | undefined }
): Bar {
	const stored = getBars(db)[id];
	const next: Bar = {
		weightG: change.weightG === undefined ? stored.weightG : change.weightG,
		maxPerEndG: change.maxPerEndG === undefined ? stored.maxPerEndG : change.maxPerEndG
	};
	db.prepare(
		`INSERT INTO bars (id, weight_g, max_per_end_g) VALUES (?, ?, ?)
		 ON CONFLICT (id) DO UPDATE SET weight_g = excluded.weight_g, max_per_end_g = excluded.max_per_end_g`
	).run(id, next.weightG, next.maxPerEndG);
	return next;
}

/** Ascending by weight. */
export function getPlates(db: DatabaseSync): Plate[] {
	return db
		.prepare('SELECT weight_g, count FROM plates ORDER BY weight_g')
		.all()
		.map((row) => ({ weightG: Number(row.weight_g), count: Number(row.count) }));
}

export function setPlate(db: DatabaseSync, { weightG, count }: Plate): Plate {
	db.prepare(
		`INSERT INTO plates (weight_g, count) VALUES (?, ?)
		 ON CONFLICT (weight_g) DO UPDATE SET count = excluded.count`
	).run(weightG, count);
	return { weightG, count };
}

export function removePlate(db: DatabaseSync, weightG: number): void {
	db.prepare('DELETE FROM plates WHERE weight_g = ?').run(weightG);
}
