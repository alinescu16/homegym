import { json } from '@sveltejs/kit';
import { literal, picklist, strictObject, variant } from 'valibot';
import { ADVICE_MINUTES } from '#lib/domain/advice.js';
import { dayOf } from '#lib/domain/day.js';
import { FIRST_MINUTES, MAX_ITEMS } from '#lib/domain/plan.js';
import { startAdvice } from '#lib/server/advice/runner.js';
import { getDb } from '#lib/server/db/index.js';
import { readPlan } from '#lib/server/db/plans.js';
import { getEnv } from '#lib/server/env.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

const Body = variant('kind', [
	strictObject({ kind: literal('review') }),
	strictObject({ kind: literal('session') }),
	strictObject({ kind: literal('complete'), minutes: picklist(ADVICE_MINUTES) })
]);

const ENOUGH_TO_REVIEW = 2;

export const POST: RequestHandler = async ({ request }) => {
	const body = await readBody(request, Body);
	if ('response' in body) return body.response;
	const db = getDb();
	const { data } = body;
	const plan = readPlan(db, dayOf(Date.now(), getEnv().tz));
	const count = plan?.items.length ?? 0;
	if (data.kind === 'review' && count < ENOUGH_TO_REVIEW) {
		return apiError(400, 'Pune cel puțin două exerciții în plan.');
	}
	if (data.kind === 'session' && count >= MAX_ITEMS)
		return apiError(400, `Un plan are cel mult ${MAX_ITEMS} de exerciții.`);
	const ofPlan = data.kind === 'session' ? (plan?.minutes ?? FIRST_MINUTES) : null;
	const started = startAdvice(db, data.kind, data.kind === 'complete' ? data.minutes : ofPlan);
	if (started === 'busy') return apiError(409, 'Claude lucrează deja la o părere.');
	return json(started, { status: 202 });
};
