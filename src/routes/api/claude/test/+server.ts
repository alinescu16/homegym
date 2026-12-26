import { json } from '@sveltejs/kit';
import { strictObject } from 'valibot';
import { FAILURE_TEXT } from '#lib/server/advice/claude.js';
import { testClaude } from '#lib/server/advice/runner.js';
import { getDb } from '#lib/server/db/index.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readBody(request, strictObject({}));
	if ('response' in body) return body.response;
	const result = await testClaude(getDb());
	if (result === 'busy') return apiError(409, 'Claude lucrează deja la o părere.');
	if (result.ok) return json({ ok: true, ms: result.ms });
	// Cancelled only when the server stops.
	const reason = result.reason === 'cancelled' ? 'failed' : result.reason;
	return json({ ok: false, error: FAILURE_TEXT[reason] });
};
