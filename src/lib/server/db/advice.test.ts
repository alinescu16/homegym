import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { AdviceDraft, AdviceKind } from '../../domain/advice.js';
import { planned } from '../../domain/advice-fixtures.js';
import { MIN, T, TZ } from '../../domain/log-fixtures.js';
import type { PlanItem } from '../../domain/plan.js';
import {
	acceptAdvice,
	createAdvice,
	dismissAdvice,
	failPending,
	finishAdvice,
	readAdvice,
	readLatestAdvice
} from './advice.js';
import { writeEntry, writeSet } from './log.js';
import { readPlan, writePlan } from './plans.js';
import { createTestDb } from './testing.js';

const TODAY = '2026-12-25';
const YESTERDAY = '2026-12-24';
const CHANGED = 'Planul s-a schimbat. Propunerea nu se mai potrivește.';

let db: DatabaseSync;
let close: () => void;
beforeEach(() => ({ db, close } = createTestDb()));
afterEach(() => close());

const draft = (
	action: AdviceDraft['action'],
	exerciseId: string,
	withExerciseId: string | null = null
): AdviceDraft => ({
	action,
	exerciseId,
	withExerciseId,
	sets: 3,
	targetLow: 8,
	targetHigh: 10,
	weightG: null,
	reason: 'Așa e mai bine.'
});
const good = { status: 'ok', source: 'claude', verdict: 'E bine.', error: null } as const;

function advise(
	kind: AdviceKind,
	items: AdviceDraft[],
	{
		day = TODAY,
		minutes = null,
		at = T
	}: { day?: string; minutes?: number | null; at?: number } = {}
) {
	const id = randomUUID();
	createAdvice(db, { id, kind, day, minutes }, at);
	finishAdvice(db, id, { ...good, items }, at + 1);
	return readAdvice(db, id)!;
}
function plan(...items: PlanItem[]): void {
	const input = { day: TODAY, name: null, minutes: 40, items };
	expect(writePlan(db, randomUUID(), input, TODAY, T).status).toBe(200);
}
const accept = (...ids: string[]) => acceptAdvice(db, ids, T, TZ);
const exercises = () => readPlan(db, TODAY)?.items.map(({ exerciseId }) => exerciseId);

describe('a request', () => {
	test('waits, then holds its answer in order, once', () => {
		const id = randomUUID();
		createAdvice(db, { id, kind: 'complete', day: TODAY, minutes: 20 }, T);
		const pending = {
			id,
			kind: 'complete',
			day: TODAY,
			createdAt: T,
			finishedAt: null,
			status: 'pending',
			source: null,
			minutes: 20,
			verdict: null,
			error: null,
			items: []
		};
		expect(readAdvice(db, id)).toEqual(pending);
		const items = [draft('add', 'pushup'), draft('add', 'curl')];
		expect(finishAdvice(db, id, { ...good, items }, T + 5)).toBe(true);
		const finished = readAdvice(db, id);
		expect(finished).toEqual({
			...pending,
			...good,
			finishedAt: T + 5,
			items: items.map((item) => ({ ...item, id: expect.any(String) as string, status: 'open' }))
		});
		const late = [draft('add', 'dip')];
		expect(finishAdvice(db, id, { ...good, items: late }, T + 9)).toBe(false);
		expect(readAdvice(db, id)).toEqual(finished);
		expect(readAdvice(db, randomUUID())).toBeNull();
	});

	test('cut off by a restart keeps only a sentence', () => {
		const id = randomUUID();
		createAdvice(db, { id, kind: 'review', day: TODAY, minutes: null }, T);
		const other = advise('complete', [draft('add', 'curl')]);
		expect(failPending(db, T + 5)).toBe(1);
		expect(failPending(db, T + 6)).toBe(0);
		expect(readAdvice(db, id)).toMatchObject({
			status: 'failed',
			source: null,
			finishedAt: T + 5,
			error: 'Serverul a repornit înainte să răspundă Claude.',
			items: []
		});
		expect(readAdvice(db, other.id)).toEqual(other);
	});

	test('the latest of today, of its kind', () => {
		advise('review', [], { day: YESTERDAY, at: T - 1000 });
		expect(readLatestAdvice(db, ['review'], TODAY)).toBeNull();
		advise('review', []);
		const latest = advise('review', []);
		const other = advise('complete', [draft('add', 'curl')]);
		expect(readLatestAdvice(db, ['review'], TODAY)?.id).toBe(latest.id);
		expect(readLatestAdvice(db, ['complete'], TODAY)?.id).toBe(other.id);
		const session = advise('session', []);
		expect(readLatestAdvice(db, ['review', 'session'], TODAY)?.id).toBe(session.id);
		const newer = advise('review', []);
		expect(readLatestAdvice(db, ['review', 'session'], TODAY)?.id).toBe(newer.id);
	});
});

describe('accepting', () => {
	test.each([
		['complete', 40, 40],
		['complete', 10, 20],
		['review', null, 60],
		['session', 90, 90]
	] as const)('without a plan makes one: %s of %s minutes', (kind, minutes, expected) => {
		const { items } = advise(kind, [draft('add', 'pushup')], { minutes });
		const answer = accept(items[0].id);
		const made = readPlan(db, TODAY)!;
		expect(made).toMatchObject({ day: TODAY, name: null, minutes: expected });
		expect(answer).toEqual({ status: 200, plan: made, added: [made.items[0].id] });
		expect(readLatestAdvice(db, [kind], TODAY)?.items[0].status).toBe('accepted');
	});

	test('twice changes nothing and answers the same', () => {
		plan(planned('dip'));
		const { items } = advise('complete', [draft('add', 'pushup'), draft('add', 'curl')]);
		const ids = items.map(({ id }) => id);
		const first = accept(...ids);
		expect(exercises()).toEqual(['dip', 'pushup', 'curl']);
		expect(first).toMatchObject({ status: 200 });
		expect((first as { added: string[] }).added).toEqual(
			readPlan(db, TODAY)!
				.items.slice(1)
				.map(({ id }) => id)
		);
		expect(accept(...ids)).toEqual(first);
		const { added } = first as { added: string[] };
		expect(accept(ids[1])).toEqual({ ...first, added: [added[1]] });
	});

	test('all: in order, without the dismissed ones and those that no longer fit', () => {
		plan(planned('pushup'));
		const drafts = ['dip', 'pushup', 'curl', 'plank'].map((id) => draft('add', id));
		const { id, items } = advise('complete', drafts);
		expect(dismissAdvice(db, items[2].id)).toBe(true);
		const answer = accept(...items.map((item) => item.id));
		expect(answer).toMatchObject({ status: 200 });
		expect(exercises()).toEqual(['pushup', 'dip', 'plank']);
		expect((answer as { added: string[] }).added).toHaveLength(2);
		const states = () => readAdvice(db, id)!.items.map(({ status }) => status);
		expect(states()).toEqual(['accepted', 'dismissed', 'dismissed', 'accepted']);
		expect(accept(...items.map((item) => item.id))).toEqual(answer);
	});

	test('what no longer fits is refused, and goes away', () => {
		plan(planned('pushup'));
		const { id, items } = advise('review', [
			draft('remove', 'dip'),
			draft('swap', 'pushup', 'curl')
		]);
		const before = readPlan(db, TODAY);
		expect(accept(items[0].id)).toEqual({ status: 409, error: CHANGED });
		expect(readPlan(db, TODAY)).toEqual(before);
		expect(readAdvice(db, id)!.items.map(({ status }) => status)).toEqual(['dismissed', 'open']);
		expect(accept(items[0].id)).toEqual({ status: 409, error: CHANGED });
	});

	test('a finished exercise is not touched', () => {
		plan(planned('pushup'), planned('dip'));
		const entryId = randomUUID();
		const at = T - 10 * MIN;
		const facts = {
			exerciseId: 'pushup',
			exerciseName: '',
			logType: 'reps',
			load: 'none'
		} as const;
		const more = { barCounted: true, planItemId: 'item-pushup', startedAt: at, createdAt: at, at };
		writeEntry(db, entryId, { ...facts, ...more }, T, TZ);
		writeSet(db, randomUUID(), { entryId, reps: 5, createdAt: at, at }, T);
		writeEntry(db, entryId, { finishedAt: at + 1, at: at + 1 }, T, TZ);
		const { items } = advise('review', [draft('remove', 'pushup')]);
		expect(accept(items[0].id)).toMatchObject({ status: 409 });
		expect(exercises()).toEqual(['pushup', 'dip']);
	});

	test('a swap keeps the other ids', () => {
		plan(planned('pushup'), planned('dip'), planned('plank'));
		const { items } = advise('review', [draft('swap', 'dip', 'curl')]);
		expect(accept(items[0].id)).toMatchObject({ status: 200, added: [] });
		const now = readPlan(db, TODAY)!.items;
		expect(now.map(({ exerciseId }) => exerciseId)).toEqual(['pushup', 'curl', 'plank']);
		expect([now[0].id, now[2].id]).toEqual(['item-pushup', 'item-plank']);
	});

	test('not the advice of yesterday, nor one that is not there', () => {
		plan(planned('pushup'));
		const before = readPlan(db, TODAY);
		const { items } = advise('complete', [draft('add', 'curl')], { day: YESTERDAY });
		expect(accept(items[0].id)).toEqual({ status: 409, error: CHANGED });
		expect(readPlan(db, TODAY)).toEqual(before);
		expect(accept(randomUUID())).toMatchObject({ status: 404 });
		expect(accept()).toMatchObject({ status: 404 });
	});
});

test('dismissing', () => {
	const { id, items } = advise('review', [draft('add', 'pushup'), draft('add', 'curl')]);
	const states = () => readAdvice(db, id)!.items.map(({ status }) => status);
	expect(dismissAdvice(db, randomUUID())).toBe(false);
	accept(items[0].id);
	expect(dismissAdvice(db, items[0].id)).toBe(true);
	expect(dismissAdvice(db, items[1].id)).toBe(true);
	expect(states()).toEqual(['accepted', 'dismissed']);
	expect(accept(items[1].id)).toEqual({ status: 409, error: CHANGED });
});
