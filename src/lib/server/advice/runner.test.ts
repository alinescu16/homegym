import { randomUUID } from 'node:crypto';
import { rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fakeClaude, isRunning, type FakeClaude } from '../../../../tests/fake-claude.js';
import type { Advice, AdviceKind } from '../../domain/advice.js';
import { planned } from '../../domain/advice-fixtures.js';
import { dayOf } from '../../domain/day.js';
import { TZ } from '../../domain/log-fixtures.js';
import { readAdvice } from '../db/advice.js';
import { writePlan } from '../db/plans.js';
import { getSetting, setSetting } from '../db/settings.js';
import { createTestDb } from '../db/testing.js';
import { DAY_LIMIT, FAILURE_TEXT, type ClaudeFailure } from './claude.js';

const { notifyChanged } = vi.hoisted(() => ({ notifyChanged: vi.fn() }));
vi.mock('../events.js', () => ({ notifyChanged }));
vi.mock('../env.js', async (original) => {
	const env = await original<typeof import('../env.js')>();
	return { ...env, getEnv: () => env.parseEnv(process.env) };
});
const askClaude = vi.hoisted(() => vi.fn<typeof import('./claude.js').askClaude>());
vi.mock('./claude.js', async (original) => {
	const claude = await original<typeof import('./claude.js')>();
	askClaude.mockImplementation(claude.askClaude);
	return { ...claude, askClaude };
});

const { cancelAdvice, startAdvice, stopClaude, testClaude } = await import('./runner.js');

let db: DatabaseSync;
let close: () => void;
let fake: FakeClaude;
beforeEach(() => {
	let dataDir: string;
	({ db, dataDir, close } = createTestDb());
	fake = fakeClaude();
	for (const [name, value] of Object.entries({ ...fake.env, DATA_DIR: dataDir, APP_TZ: TZ })) {
		vi.stubEnv(name, value);
	}
	notifyChanged.mockClear();
});
afterEach(async () => {
	stopClaude();
	await expect
		.poll(() =>
			fake
				.calls()
				.flatMap(({ pids }) => pids)
				.some(isRunning)
		)
		.toBe(false);
	close();
	vi.unstubAllEnvs();
	rmSync(fake.env.FAKE_CLAUDE_DIR, { recursive: true, force: true });
});

const add = (exerciseId: string, more: object = {}) => ({
	action: 'add',
	exerciseId,
	reason: 'Așa e mai bine.',
	...more
});
const answer = (...items: object[]) =>
	fake.next({ mode: 'answer', output: { verdict: 'E bine.', items } });
function start(...given: [kind: AdviceKind, minutes: number | null]): string {
	const started = startAdvice(db, ...given);
	if (started === 'busy') throw new Error('busy');
	return started.id;
}
function plan(id: string, ...exerciseIds: string[]): void {
	const today = dayOf(Date.now(), TZ);
	const items = exerciseIds.map((exerciseId) => planned(exerciseId));
	writePlan(db, id, { day: today, name: null, minutes: 60, items }, today, Date.now());
}
const read = (id: string) => readAdvice(db, id)!;
async function finished(id: string): Promise<Advice> {
	await expect.poll(() => read(id).status, { timeout: 5000 }).not.toBe('pending');
	return read(id);
}
const hanging = async (count = 1) =>
	expect.poll(() => fake.calls().length, { timeout: 5000 }).toBe(count);

test('from the question to a safe answer, in the background', async () => {
	answer(add('invented'), add('deadlift', { weightKg: 100, sets: 9 }), add('pushup'));
	const id = start('complete', 20);
	expect(read(id)).toMatchObject({ status: 'pending', kind: 'complete', minutes: 20 });
	expect(notifyChanged).toHaveBeenCalledTimes(1);
	const advice = await finished(id);
	expect(advice).toMatchObject({
		status: 'ok',
		source: 'claude',
		verdict: 'E bine.',
		error: null,
		items: [
			{ exerciseId: 'deadlift', weightG: 15_000, sets: 6 },
			{ exerciseId: 'pushup', weightG: null }
		]
	});
	expect(advice.items).toHaveLength(2);
	expect(notifyChanged).toHaveBeenCalledTimes(2);
	expect(JSON.parse(fake.calls()[0].stdin)).toMatchObject({ minutes: 20 });
});

describe('without an answer the rules speak', () => {
	test.each<[Parameters<FakeClaude['next']>[0]['mode'], Exclude<ClaudeFailure, 'cancelled'>]>([
		['signed_out', 'signed_out'],
		['limit', 'limit'],
		['offline', 'offline'],
		['garbage', 'invalid'],
		['crash', 'failed']
	])('%s', async (mode, reason) => {
		fake.next({ mode });
		const failed = { status: 'failed', source: 'rules', error: FAILURE_TEXT[reason] };
		const complete = await finished(start('complete', 20));
		expect(complete).toMatchObject({ ...failed, verdict: null });
		expect(complete.items.length).toBeGreaterThan(0);
		expect(await finished(start('review', null))).toMatchObject({ ...failed, items: [] });
	});

	test('no program', async () => {
		vi.stubEnv('CLAUDE_PATH', '/nowhere/claude');
		expect(await finished(start('complete', 20))).toMatchObject({
			status: 'failed',
			source: 'rules',
			error: FAILURE_TEXT.missing
		});
	});

	test('a program that can not even be looked at', async () => {
		// ELOOP on Linux; on Windows a shortcut of the store gives EACCES or UNKNOWN.
		const loop = join(fake.env.FAKE_CLAUDE_DIR, 'claude');
		symlinkSync(loop, loop);
		vi.stubEnv('CLAUDE_PATH', '');
		vi.stubEnv('PATH', fake.env.FAKE_CLAUDE_DIR);
		expect(await finished(start('complete', 20))).toMatchObject({
			status: 'failed',
			source: 'rules',
			error: FAILURE_TEXT.missing
		});
	});

	test('anything unexpected on the way', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		askClaude.mockRejectedValueOnce(new Error('boom'));
		const advice = await finished(start('complete', 20));
		expect(advice).toMatchObject({
			status: 'failed',
			source: 'rules',
			error: FAILURE_TEXT.failed
		});
		expect(advice.items.length).toBeGreaterThan(0);
		expect(log).toHaveBeenCalledOnce();
		log.mockRestore();
		expect(startAdvice(db, 'review', null)).not.toBe('busy');
	});

	test('an answer with nothing that can be used', async () => {
		answer(add('invented'));
		expect(await finished(start('complete', 20))).toMatchObject({
			status: 'failed',
			source: 'rules',
			error: FAILURE_TEXT.invalid
		});
	});

	test('no items: a sentence', async () => {
		setSetting(db, 'limits', { dayMax: 1 });
		fake.next({ mode: 'crash' });
		expect(await finished(start('complete', 20))).toMatchObject({
			source: 'rules',
			items: [],
			verdict: 'Nu am găsit un exercițiu potrivit pentru timpul și limitele de azi.'
		});
	});
});

test('one at a time; a cancelled one is answered by the rules at once', async () => {
	fake.next({ mode: 'hang' });
	const id = start('complete', 20);
	await hanging();
	expect(startAdvice(db, 'review', null)).toBe('busy');
	expect(await testClaude(db)).toBe('busy');

	const cancelled = cancelAdvice(db, id)!;
	expect(cancelled).toMatchObject({ status: 'cancelled', source: 'rules', error: null });
	expect(cancelled.items.length).toBeGreaterThan(0);
	answer(add('pushup'));
	const other = start('complete', 20);
	expect(await finished(other)).toMatchObject({ status: 'ok', source: 'claude' });
	const [{ pids }] = fake.calls();
	await expect.poll(() => pids.some(isRunning), { timeout: 3000 }).toBe(false);
	expect(read(id)).toEqual(cancelled);
	expect(cancelAdvice(db, id)).toEqual(cancelled);
	expect(cancelAdvice(db, other)).toMatchObject({ status: 'ok' });
	expect(cancelAdvice(db, randomUUID())).toBeNull();
});

test('a late answer after a cancel is ignored', async () => {
	fake.next({ mode: 'answer', delayMs: 300, output: { verdict: 'Târziu.', items: [add('curl')] } });
	const id = start('complete', 20);
	const cancelled = cancelAdvice(db, id);
	await new Promise((done) => setTimeout(done, 700));
	expect(read(id)).toEqual(cancelled);
});

test('without Claude nothing is asked and nothing is wrong', async () => {
	setSetting(db, 'useClaude', false);
	answer(add('pushup'));
	const id = start('complete', 20);
	expect(read(id)).toMatchObject({ status: 'ok', source: 'rules', error: null });
	expect(read(id).items.length).toBeGreaterThan(0);
	await new Promise((done) => setTimeout(done, 200));
	expect(fake.calls()).toEqual([]);
	expect(startAdvice(db, 'complete', 20)).not.toBe('busy');
});

test('the answer is held against the plan as it is by then', async () => {
	const planId = randomUUID();
	plan(planId, 'dip', 'curl');
	const remove = (exerciseId: string) => ({ ...add(exerciseId), action: 'remove' });
	fake.next({
		mode: 'answer',
		delayMs: 400,
		output: { verdict: 'E bine.', items: [remove('dip'), remove('curl'), add('pushup')] }
	});
	const id = start('review', null);
	await hanging();
	plan(planId, 'curl', 'pushup');
	expect((await finished(id)).items).toMatchObject([{ action: 'remove', exerciseId: 'curl' }]);
	const { plan: asked } = JSON.parse(fake.calls()[0].stdin) as { plan: { id: string }[] };
	expect(asked.map((item) => item.id)).toEqual(['dip', 'curl']);
});

test('a whole session around the plan, from Claude or from the rules', async () => {
	plan(randomUUID(), 'dip');
	answer(add('rope', { withExerciseId: 'dip' }), add('deadlift'), add('dip'));
	expect(await finished(start('session', 60))).toMatchObject({
		kind: 'session',
		status: 'ok',
		minutes: 60,
		items: [
			{ exerciseId: 'rope', withExerciseId: 'dip' },
			{ exerciseId: 'deadlift', withExerciseId: null }
		]
	});
	fake.next({ mode: 'limit' });
	const byRules = await finished(start('session', 60));
	expect(byRules).toMatchObject({ status: 'failed', source: 'rules', error: FAILURE_TEXT.limit });
	expect(byRules.items.length).toBeGreaterThan(1);
	expect(byRules.items.map(({ exerciseId }) => exerciseId)).not.toContain('dip');
});

test('the connection alone, with a tiny question', async () => {
	fake.next({ mode: 'answer', output: { ok: true } });
	expect(await testClaude(db)).toMatchObject({ ok: true });
	expect(fake.calls()[0].stdin.length).toBeLessThan(100);
	fake.next({ mode: 'signed_out' });
	expect(await testClaude(db)).toMatchObject({ ok: false, reason: 'signed_out' });
});

test('past the limit of the day the program is not started', async () => {
	const day = dayOf(Date.now(), TZ);
	setSetting(db, 'claudeStarts', { day, count: DAY_LIMIT - 2 });
	fake.next({ mode: 'answer', output: { ok: true } });
	expect(await testClaude(db)).toMatchObject({ ok: true });
	answer(add('pushup'));
	expect(await finished(start('complete', 20))).toMatchObject({ source: 'claude' });
	expect(fake.calls()).toHaveLength(2);

	const late = await finished(start('complete', 20));
	expect(late).toMatchObject({
		status: 'failed',
		source: 'rules',
		error: FAILURE_TEXT.day_limit
	});
	expect(late.items.length).toBeGreaterThan(0);
	expect(await testClaude(db)).toMatchObject({ ok: false, reason: 'day_limit' });
	expect(fake.calls()).toHaveLength(2);
	expect(getSetting(db, 'claudeStarts', null)).toEqual({ day, count: DAY_LIMIT });

	setSetting(db, 'claudeStarts', { day: '2026-01-01', count: DAY_LIMIT });
	answer(add('pushup'));
	expect(await finished(start('complete', 20))).toMatchObject({ source: 'claude' });
	expect(getSetting(db, 'claudeStarts', null)).toEqual({ day, count: 1 });
});

test('stopping leaves the request to be ended at the next start', async () => {
	fake.next({ mode: 'hang' });
	const id = start('complete', 20);
	await hanging();
	stopClaude();
	await expect.poll(() => fake.calls()[0].pids.some(isRunning), { timeout: 3000 }).toBe(false);
	await new Promise((done) => setTimeout(done, 100));
	expect(read(id).status).toBe('pending');
});
