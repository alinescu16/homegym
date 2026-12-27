import { json } from '@sveltejs/kit';
import { strictObject } from 'valibot';
import { withoutHidden } from '#lib/domain/advice.js';
import { acceptAdvice, readAdvice } from '#lib/server/db/advice.js';
import { getDb } from '#lib/server/db/index.js';
import { getEnv } from '#lib/server/env.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import { listExercises } from '#lib/server/library.js';
import type { RequestHandler } from './$types';

/** Everything that is still open, except what was hidden since. */
export const POST: RequestHandler = async ({ params, request }) => {
	const body = await readBody(request, strictObject({}));
	if ('response' in body) return body.response;
	const db = getDb();
	const hidden = new Set(listExercises(db).flatMap(({ id, hidden }) => (hidden ? id : [])));
	const items = withoutHidden(readAdvice(db, params.id)?.items ?? [], (id) => hidden.has(id));
	const ids = items.map(({ id }) => id);
	const answer = acceptAdvice(db, ids, Date.now(), getEnv().tz);
	// Also after a refusal: what no longer fits has gone.
	notifyChanged();
	if (answer.status !== 200) return apiError(answer.status, answer.error);
	const { plan, added } = answer;
	return json({ plan, added });
};
