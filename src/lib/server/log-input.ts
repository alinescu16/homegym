import { json } from '@sveltejs/kit';
import {
	boolean,
	integer,
	is,
	maxLength,
	maxValue,
	minValue,
	nonEmpty,
	nullable,
	number,
	optional,
	picklist,
	pipe,
	regex,
	strictObject,
	string
} from 'valibot';
import { LOG_TYPES } from '../domain/exercise.js';
import { LOADS, MAX_WEIGHT_G } from '../domain/plates.js';
import type { Written } from './db/log.js';
import { notifyChanged } from './events.js';
import { apiError } from './http.js';

const MAX_AHEAD_MS = 5 * 60_000;
const MAX_DURATION_MS = 12 * 60 * 60_000;

const Id = pipe(string(), regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i));

/** An id made by `crypto.randomUUID()`. */
export const isId = (text: string): boolean => is(Id, text);

const whole = (min: number, max: number) => pipe(number(), integer(), minValue(min), maxValue(max));
const time = whole(0, Number.MAX_SAFE_INTEGER);
const target = optional(nullable(whole(0, MAX_DURATION_MS / 1000)));
const text = pipe(string(), nonEmpty(), maxLength(200));

/** `at` is the moment of the change; the server lowers it to its own clock. */
export const EntryInput = strictObject({
	at: time,
	exerciseId: optional(text),
	exerciseName: optional(text),
	logType: optional(picklist(LOG_TYPES)),
	load: optional(picklist(LOADS)),
	startedAt: optional(time),
	finishedAt: optional(time),
	planItemId: optional(nullable(Id)),
	targetSets: target,
	targetLow: target,
	targetHigh: target,
	barCounted: optional(boolean()),
	feel: optional(nullable(picklist(['easy', 'right', 'hard']))),
	note: optional(pipe(string(), maxLength(500))),
	createdAt: optional(time),
	deletedAt: optional(time)
});

export const SetInput = strictObject({
	at: time,
	entryId: optional(Id),
	startedAt: optional(nullable(time)),
	stoppedAt: optional(time),
	durationMs: optional(nullable(whole(0, MAX_DURATION_MS))),
	reps: optional(nullable(whole(1, 100))),
	toFailure: optional(boolean()),
	weightG: optional(nullable(whole(0, MAX_WEIGHT_G))),
	pace: optional(nullable(picklist(['easy', 'brisk']))),
	createdAt: optional(time),
	deletedAt: optional(time)
});

/**
 * A phone's clock can be a little ahead, not more. The rest of the change is right, so
 * the queue keeps it and tries again: with time it becomes past.
 */
export function refuseAhead(
	changes: Partial<Record<'startedAt' | 'stoppedAt' | 'finishedAt' | 'createdAt', number | null>>
): Response | null {
	const { startedAt, stoppedAt, finishedAt, createdAt } = changes;
	const latest = Math.max(startedAt ?? 0, stoppedAt ?? 0, finishedAt ?? 0, createdAt ?? 0);
	if (latest <= Date.now() + MAX_AHEAD_MS) return null;
	return json(
		{ error: 'Ceasul telefonului e înaintea celui al aplicației.', code: 'ahead' },
		{ status: 400 }
	);
}

export const badLogInput = () => apiError(400, 'Datele trimise nu sunt corecte.');

/** The stored record, or why it was refused; open pages hear only of real changes. */
export function answerWrite(written: Written<object>): Response {
	if (written.status !== 200) {
		const { status, error, code } = written;
		return json(code ? { error, code } : { error }, { status });
	}
	if (written.changed) notifyChanged();
	return json(written.record);
}
