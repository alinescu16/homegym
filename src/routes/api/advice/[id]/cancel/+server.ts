import { json } from '@sveltejs/kit';
import { strictObject } from 'valibot';
import { cancelAdvice } from '#lib/server/advice/runner.js';
import { getDb } from '#lib/server/db/index.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const body = await readBody(request, strictObject({}));
	if ('response' in body) return body.response;
	const advice = cancelAdvice(getDb(), params.id);
	return advice ? json(advice) : apiError(404, 'Nu găsesc propunerea.');
};
