import { getDb } from '#lib/server/db/index.js';
import { writeSet } from '#lib/server/db/log.js';
import { readBody } from '#lib/server/http.js';
import { answerWrite, badLogInput, isId, refuseAhead, SetInput } from '#lib/server/log-input.js';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ params, request }) => {
	if (!isId(params.id)) return badLogInput();
	const body = await readBody(request, SetInput);
	if ('response' in body) return body.response;
	const refused = refuseAhead(body.data);
	if (refused) return refused;
	return answerWrite(writeSet(getDb(), params.id, body.data, Date.now()));
};
