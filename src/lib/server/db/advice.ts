import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';
import {
	applyAdvice,
	type Advice,
	type AdviceDraft,
	type AdviceItem,
	type AdviceKind
} from '../../domain/advice.js';
import { dayOf } from '../../domain/day.js';
import { itemProgress, MINUTES, newPlan, type Plan, type PlanInput } from '../../domain/plan.js';
import { readDays } from './log.js';
import { transaction } from './migrate.js';
import { readPlan, writePlan } from './plans.js';

type Row = Record<string, SQLOutputValue>;

const toItem = (row: Row): AdviceItem => ({
	id: String(row.id),
	action: row.action as AdviceItem['action'],
	exerciseId: String(row.exercise_id),
	withExerciseId: row.with_exercise_id as string | null,
	sets: row.sets as number | null,
	targetLow: row.target_low as number | null,
	targetHigh: row.target_high as number | null,
	weightG: row.weight_g as number | null,
	reason: String(row.reason),
	status: row.status as AdviceItem['status']
});

function read(db: DatabaseSync, where: string, ...values: SQLInputValue[]): Advice | null {
	const row = db.prepare(`SELECT * FROM advice WHERE ${where} LIMIT 1`).get(...values);
	if (!row) return null;
	return {
		id: String(row.id),
		kind: row.kind as AdviceKind,
		day: String(row.day),
		createdAt: Number(row.created_at),
		finishedAt: row.finished_at as number | null,
		status: row.status as Advice['status'],
		source: row.source as Advice['source'],
		minutes: row.minutes as number | null,
		verdict: row.verdict as string | null,
		error: row.error as string | null,
		items: db
			.prepare('SELECT * FROM advice_items WHERE advice_id = ? ORDER BY position')
			.all(row.id)
			.map(toItem)
	};
}

export const readAdvice = (db: DatabaseSync, id: string): Advice | null => read(db, 'id = ?', id);

/** The one to show: an older day's is over. */
export const readLatestAdvice = (
	db: DatabaseSync,
	kinds: AdviceKind[],
	day: string
): Advice | null =>
	read(
		db,
		`kind IN (${kinds.map(() => '?').join()}) AND day = ? ORDER BY created_at DESC, rowid DESC`,
		...kinds,
		day
	);

export function createAdvice(
	db: DatabaseSync,
	{ id, kind, day, minutes }: Pick<Advice, 'id' | 'kind' | 'day' | 'minutes'>,
	now: number
): void {
	db.prepare(
		`INSERT INTO advice (id, kind, day, created_at, status, minutes)
		 VALUES (?, ?, ?, ?, 'pending', ?)`
	).run(id, kind, day, now, minutes);
}

/** Stores the answer; false when it has one already, for example because it was cancelled. */
export function finishAdvice(
	db: DatabaseSync,
	id: string,
	{
		status,
		source,
		verdict,
		error,
		items
	}: Pick<Advice, 'status' | 'source' | 'verdict' | 'error'> & { items: AdviceDraft[] },
	now: number
): boolean {
	return transaction(db, () => {
		const { changes } = db
			.prepare(
				`UPDATE advice SET status = ?, source = ?, verdict = ?, error = ?, finished_at = ?
				 WHERE id = ? AND status = 'pending'`
			)
			.run(status, source, verdict, error, now, id);
		if (changes === 0) return false;
		const insert = db.prepare(
			`INSERT INTO advice_items (id, advice_id, position, action, exercise_id, with_exercise_id,
			   sets, target_low, target_high, weight_g, reason)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		);
		for (const [position, item] of items.entries()) {
			const { action, exerciseId, withExerciseId, sets, targetLow, targetHigh, weightG } = item;
			const subject = [action, exerciseId, withExerciseId];
			const dose = [sets, targetLow, targetHigh, weightG];
			insert.run(randomUUID(), id, position, ...subject, ...dose, item.reason);
		}
		return true;
	});
}

/** For the start: nobody works on them any more. Gives how many there were. */
export function failPending(db: DatabaseSync, now: number): number {
	const { changes } = db
		.prepare(
			`UPDATE advice SET status = 'failed', source = NULL, error = ?, finished_at = ?
			 WHERE status = 'pending'`
		)
		.run('Serverul a repornit înainte să răspundă Claude.', now);
	return Number(changes);
}

export type AcceptedAdvice =
	| { status: 200; plan: Plan; /** Of the plan of today, for each `add`. */ added: string[] }
	| { status: 404 | 409; error: string };

const CHANGED = {
	status: 409,
	error: 'Planul s-a schimbat. Propunerea nu se mai potrivește.'
} as const;

/** A plan for the minutes that were asked for, or the nearest longer time it can have. */
function planFor(today: string, minutes: number | null): PlanInput {
	const plan = newPlan(today);
	return minutes === null
		? plan
		: { ...plan, minutes: MINUTES.find((each) => each >= minutes) ?? minutes };
}

/**
 * Makes the changes `itemIds` of one advice in the plan of today. What no longer fits is put
 * away; an item accepted before counts, but changes nothing again.
 */
export function acceptAdvice(
	db: DatabaseSync,
	itemIds: string[],
	now: number,
	tz: string
): AcceptedAdvice {
	return transaction(db, (): AcceptedAdvice => {
		const advice =
			itemIds.length === 0
				? null
				: read(db, 'id = (SELECT advice_id FROM advice_items WHERE id = ?)', itemIds[0]);
		if (!advice) return { status: 404, error: 'Nu găsesc propunerea.' };
		const today = dayOf(now, tz);
		if (advice.day !== today) return CHANGED;

		const stored = readPlan(db, today);
		const entries = readDays(db, today, today, now);
		const done = (stored?.items ?? [])
			.filter((item) => itemProgress(item, entries).done)
			.map(({ exerciseId }) => exerciseId);
		const asked = advice.items.filter(({ id }) => itemIds.includes(id));
		const accepted = asked.filter(({ status }) => status === 'accepted');
		const refused: AdviceItem[] = [];
		const before: PlanInput = stored ?? planFor(today, advice.minutes);
		let next = before;
		for (const item of asked.filter(({ status }) => status === 'open')) {
			const changed = applyAdvice(next, item, randomUUID, done);
			next = changed ?? next;
			(changed ? accepted : refused).push(item);
		}

		let plan = stored;
		if (next !== before) {
			const written = writePlan(db, stored?.id ?? randomUUID(), next, today, now);
			if (written.status !== 200) return { status: 409, error: written.error };
			plan = written.plan;
		}
		const setStatus = db.prepare('UPDATE advice_items SET status = ? WHERE id = ?');
		for (const { id } of accepted) setStatus.run('accepted', id);
		for (const { id } of refused) setStatus.run('dismissed', id);
		if (accepted.length === 0 || !plan) return CHANGED;

		const { items } = plan;
		const added = advice.items
			.filter((item) => item.action === 'add' && accepted.some(({ id }) => id === item.id))
			.flatMap(({ exerciseId }) => items.find((item) => item.exerciseId === exerciseId)?.id ?? []);
		return { status: 200, plan, added };
	});
}

/** False when there is no such change. One that was accepted stays so. */
export function dismissAdvice(db: DatabaseSync, itemId: string): boolean {
	db.prepare("UPDATE advice_items SET status = 'dismissed' WHERE id = ? AND status = 'open'").run(
		itemId
	);
	return db.prepare('SELECT 1 FROM advice_items WHERE id = ?').get(itemId) !== undefined;
}
