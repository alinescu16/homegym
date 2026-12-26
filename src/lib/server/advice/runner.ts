import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { checkAnswer, type Advice, type AdviceKind } from '../../domain/advice.js';
import { completeByRules, nothingText } from '../../domain/complete.js';
import { dayOf } from '../../domain/day.js';
import { createAdvice, finishAdvice, readAdvice } from '../db/advice.js';
import { getSetting, setSetting } from '../db/settings.js';
import { getEnv } from '../env.js';
import { notifyChanged } from '../events.js';
import {
	askClaude,
	DAY_LIMIT,
	FAILURE_TEXT,
	findClaude,
	type ClaudeFailure,
	type ClaudeResult
} from './claude.js';
import { buildContext } from './question.js';

/** The one request to Claude that may be under way. */
type Running = { adviceId: string | null; stop: AbortController };

// On `globalThis`, so a dev reload doesn't forget it.
const store = globalThis as typeof globalThis & { homegymClaude?: Running | undefined };

function begin(adviceId: string | null): Running {
	return (store.homegymClaude = { adviceId, stop: new AbortController() });
}

/** Lets the next one begin; one that was stopped has been replaced already, maybe. */
function end(running: Running): void {
	if (store.homegymClaude === running) store.homegymClaude = undefined;
}

export function usesClaude(db: DatabaseSync): boolean {
	return getSetting(db, 'useClaude', true);
}

function isFile(path: string): boolean {
	try {
		return statSync(path).isFile();
	} catch {
		// Not only a missing one: Windows refuses to look at some of its own shortcuts.
		return false;
	}
}

type Starts = { day: string; count: number };

/** Counts one more start of today; false when there were enough. */
function mayStart(db: DatabaseSync): boolean {
	const day = dayOf(Date.now(), getEnv().tz);
	const last = getSetting<Starts | null>(db, 'claudeStarts', null);
	const count = last?.day === day ? last.count : 0;
	if (count >= DAY_LIMIT) return false;
	setSetting(db, 'claudeStarts', { day, count: count + 1 } satisfies Starts);
	return true;
}

async function ask(
	db: DatabaseSync,
	question: { system: string; schema: object; prompt: string },
	{ stop }: Running
): Promise<ClaudeResult> {
	const { claudePath, dataDir } = getEnv();
	// Looked for each time: an installation is noticed without a restart.
	const command = findClaude({
		...(claudePath ? { claudePath } : {}),
		platform: process.platform,
		env: process.env,
		isFile
	});
	if (command && !mayStart(db)) return { ok: false, reason: 'day_limit', ms: 0 };
	return askClaude({ ...question, command, dataDir, signal: stop.signal });
}

type Request = { id: string; kind: AdviceKind; minutes: number | null };

/** What the rules propose, and in the error why it isn't Claude who does. */
function finishByRules(
	db: DatabaseSync,
	{ id, kind, minutes }: Request,
	status: Advice['status'],
	reason: Exclude<ClaudeFailure, 'cancelled'> | null = null
): boolean {
	const now = Date.now();
	const error = reason && FAILURE_TEXT[reason];
	if (kind === 'review') {
		// The page shows the warnings, which follow the plan.
		return finishAdvice(db, id, { status, source: 'rules', verdict: null, error, items: [] }, now);
	}
	const { rules, allowed } = buildContext(db, kind, minutes, now, getEnv().tz);
	const items = completeByRules(rules);
	const trained = [...allowed.values()].flatMap(({ exercise }) => exercise.mainMuscles);
	const verdict = items.length ? null : nothingText(rules.week, rules.limits, trained);
	return finishAdvice(db, id, { status, source: 'rules', verdict, error, items }, now);
}

async function answer(db: DatabaseSync, request: Request, running: Running): Promise<void> {
	const { id, kind, minutes } = request;
	const { tz } = getEnv();
	const result = await ask(db, buildContext(db, kind, minutes, Date.now(), tz), running);
	// Cancelled, or the server stops: who did it has said what follows.
	if (running.stop.signal.aborted) return;
	let reason: ClaudeFailure = 'invalid';
	if (result.ok) {
		const now = Date.now();
		// The plan may have changed meanwhile.
		const { allowed, plan, done } = buildContext(db, kind, minutes, now, tz);
		const checked = checkAnswer(kind, result.output, { allowed, plan, done });
		if (checked) {
			finishAdvice(db, id, { ...checked, status: 'ok', source: 'claude', error: null }, now);
			return;
		}
	} else {
		reason = result.reason;
	}
	if (reason !== 'cancelled') finishByRules(db, request, 'failed', reason);
}

async function work(db: DatabaseSync, request: Request, running: Running): Promise<void> {
	try {
		await answer(db, request, running);
	} catch (error) {
		console.error(error);
		if (running.stop.signal.aborted) return;
		finishByRules(db, request, 'failed', 'failed');
	} finally {
		end(running);
		if (!running.stop.signal.aborted) notifyChanged();
	}
}

/** Begins a request and gives its id at once; the answer comes into the database. */
export function startAdvice(
	db: DatabaseSync,
	kind: AdviceKind,
	minutes: number | null
): { id: string } | 'busy' {
	if (store.homegymClaude) return 'busy';
	const request: Request = { id: randomUUID(), kind, minutes };
	const now = Date.now();
	createAdvice(db, { ...request, day: dayOf(now, getEnv().tz) }, now);
	if (usesClaude(db)) {
		work(db, request, begin(request.id)).catch((error: unknown) => console.error(error));
	} else {
		finishByRules(db, request, 'ok');
	}
	notifyChanged();
	return { id: request.id };
}

/** Stops waiting: gives what the rules propose at once. Null when there is no such request. */
export function cancelAdvice(db: DatabaseSync, id: string): Advice | null {
	const advice = readAdvice(db, id);
	if (advice?.status !== 'pending') return advice;
	const running = store.homegymClaude;
	if (running?.adviceId === id) {
		running.stop.abort();
		end(running);
	}
	finishByRules(db, advice, 'cancelled');
	notifyChanged();
	return readAdvice(db, id);
}

const TINY = {
	system: 'Answer as briefly as possible.',
	schema: {
		type: 'object',
		additionalProperties: false,
		required: ['ok'],
		properties: { ok: { type: 'boolean' } }
	},
	prompt: 'Reply with ok set to true.'
};

/** Whether Claude answers at all. */
export async function testClaude(db: DatabaseSync): Promise<ClaudeResult | 'busy'> {
	if (store.homegymClaude) return 'busy';
	const running = begin(null);
	try {
		return await ask(db, TINY, running);
	} finally {
		end(running);
	}
}

/** For the shutdown: what is under way is ended by the next start. */
export function stopClaude(): void {
	const running = store.homegymClaude;
	if (!running) return;
	running.stop.abort();
	end(running);
}
