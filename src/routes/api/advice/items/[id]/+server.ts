import { json } from '@sveltejs/kit';
import { picklist, strictObject } from 'valibot';
import { dayOf } from '#lib/domain/day.js';
import { acceptAdvice, dismissAdvice } from '#lib/server/db/advice.js';
import { getDb } from '#lib/server/db/index.js';
import { readPlan } from '#lib/server/db/plans.js';
import { getEnv } from '#lib/server/env.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

const Body = strictObject({ status: picklist(['accepted', 'dismissed']) });

export const PATCH: RequestHandler = async ({ params, request }) => {
	const body = await readBody(request, Body);
	if ('response' in body) return body.response;
	const [db, now, { tz }] = [getDb(), Date.now(), getEnv()];
	if (body.data.status === 'dismissed') {
		if (!dismissAdvice(db, params.id)) return apiError(404, 'Nu găsesc propunerea.');
		notifyChanged();
		return json({ plan: readPlan(db, dayOf(now, tz)) });
	}
	const answer = acceptAdvice(db, [params.id], now, tz);
	// Also after a refusal: what no longer fits has gone.
	notifyChanged();
	if (answer.status !== 200) return apiError(answer.status, answer.error);
	return json({ plan: answer.plan });
};
