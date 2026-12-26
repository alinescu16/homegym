import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import { MAX_ITEMS, type Plan, type PlanInput, type PlanItem } from '../../domain/plan.js';
import { catalog } from '../library.js';
import { transaction } from './migrate.js';

type Row = Record<string, SQLOutputValue>;

/** Live plans with their items; an item whose exercise left the catalog isn't among them. */
function load(db: DatabaseSync, where: string, ...values: SQLInputValue[]): Plan[] {
	const itemsOf = db.prepare(
		`SELECT id, exercise_id, sets, target_low, target_high, weight_g FROM plan_items
		 WHERE plan_id = ? ORDER BY position`
	);
	return db
		.prepare(
			`SELECT id, day, name, minutes, created_at, updated_at FROM plans
			 WHERE deleted_at IS NULL AND ${where}`
		)
		.all(...values)
		.map((row) => ({
			id: String(row.id),
			day: row.day as string | null,
			name: row.name as string | null,
			minutes: row.minutes as number | null,
			items: itemsOf
				.all(row.id)
				.map(toItem)
				.filter(({ exerciseId }) => catalog().has(exerciseId)),
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at)
		}));
}

const toItem = (row: Row): PlanItem => ({
	id: String(row.id),
	exerciseId: String(row.exercise_id),
	sets: Number(row.sets),
	targetLow: Number(row.target_low),
	targetHigh: Number(row.target_high),
	weightG: row.weight_g as number | null
});

export function readPlan(db: DatabaseSync, day: string): Plan | null {
	return load(db, 'day = ?', day)[0] ?? null;
}

/** By name. */
export function readFavourites(db: DatabaseSync): Plan[] {
	return load(db, 'day IS NULL ORDER BY created_at, id').sort((a, b) =>
		(a.name ?? '').localeCompare(b.name ?? '', 'ro')
	);
}

export type WrittenPlan =
	| { status: 200; plan: Plan }
	/** `plan`: the one of today, with which the page can go on. */
	| { status: 409; error: string; plan: Plan | null }
	| { status: 400; error: string };

/** Why the items can't belong to the plan `id`, or null. */
function refuseItems(db: DatabaseSync, id: string, items: PlanItem[]): string | null {
	if (items.length > MAX_ITEMS) return `Un plan are cel mult ${MAX_ITEMS} de exerciții.`;
	if (items.some(({ exerciseId }) => !catalog().has(exerciseId))) return 'Exercițiul nu există.';
	const distinct = (key: 'id' | 'exerciseId') => new Set(items.map((item) => item[key])).size;
	const elsewhere = db.prepare('SELECT 1 FROM plan_items WHERE id = ? AND plan_id <> ?');
	const isWrong =
		distinct('id') < items.length ||
		distinct('exerciseId') < items.length ||
		items.some((item) => elsewhere.get(item.id, id) !== undefined);
	return isWrong ? 'Datele trimise nu sunt corecte.' : null;
}

/** Stores the whole plan in place of what was there. The last write wins, but only on the day itself. */
export function writePlan(
	db: DatabaseSync,
	id: string,
	{ day, name, minutes, items }: PlanInput,
	today: string,
	now: number
): WrittenPlan {
	return transaction(db, (): WrittenPlan => {
		const stored = db.prepare('SELECT day, updated_at, deleted_at FROM plans WHERE id = ?').get(id);
		if (
			(day === null) === (name === null) ||
			(stored && (stored.day === null) !== (day === null))
		) {
			return { status: 400, error: 'Datele trimise nu sunt corecte.' };
		}
		const current = readPlan(db, today);
		const conflict = (error: string): WrittenPlan => ({ status: 409, error, plan: current });
		if (day !== null) {
			if (day !== today || (stored && stored.day !== today)) {
				return conflict('Ziua planului s-a încheiat.');
			}
			if (current && current.id !== id) {
				return conflict('Ai deja un plan pentru azi, făcut pe alt ecran.');
			}
		}
		if (stored && stored.deleted_at !== null) return conflict('Planul acesta a fost șters.');
		const error = refuseItems(db, id, items);
		if (error) return { status: 400, error };

		const updatedAt = stored ? Math.max(Number(stored.updated_at) + 1, now) : now;
		db.prepare(
			`INSERT INTO plans (id, day, name, minutes, favourite, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT (id) DO UPDATE SET
			   name = excluded.name, minutes = excluded.minutes, updated_at = excluded.updated_at`
		).run(id, day, name, minutes, Number(day === null), now, updatedAt);
		db.prepare('DELETE FROM plan_items WHERE plan_id = ?').run(id);
		const insert = db.prepare(
			`INSERT INTO plan_items
			   (id, plan_id, position, exercise_id, sets, target_low, target_high, weight_g)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		);
		for (const [position, item] of items.entries()) {
			const { exerciseId, sets, targetLow, targetHigh, weightG } = item;
			insert.run(item.id, id, position, exerciseId, sets, targetLow, targetHigh, weightG);
		}
		return { status: 200, plan: load(db, 'id = ?', id)[0] };
	});
}

/** False when there never was such a plan. Its entries in the log stay. */
export function deletePlan(db: DatabaseSync, id: string, now: number): boolean {
	db.prepare(
		'UPDATE plans SET deleted_at = ?, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND deleted_at IS NULL'
	).run(now, now, id);
	return db.prepare('SELECT 1 FROM plans WHERE id = ?').get(id) !== undefined;
}
