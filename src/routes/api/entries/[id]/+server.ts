import { getDb } from '#lib/server/db/index.js';
import { writeEntry } from '#lib/server/db/log.js';
import { getEnv } from '#lib/server/env.js';
import { readBody } from '#lib/server/http.js';
import { answerWrite, badLogInput, EntryInput, isId, refuseAhead } from '#lib/server/log-input.js';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ params, request }) => {
	if (!isId(params.id)) return badLogInput();
	const body = await readBody(request, EntryInput);
	if ('response' in body) return body.response;
	const refused = refuseAhead(body.data);
	if (refused) return refused;
	return answerWrite(writeEntry(getDb(), params.id, body.data, Date.now(), getEnv().tz));
};
