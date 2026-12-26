import { json } from '@sveltejs/kit';
import { strictObject } from 'valibot';
import { getBackups } from '#lib/server/backup.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readBody(request, strictObject({}));
	if ('response' in body) return body.response;
	try {
		return json(await getBackups().backUpNow());
	} catch (error) {
		console.error(error);
		return apiError(500, 'Nu am putut face copia. Vezi dacă mai e loc pe disc.');
	}
};
