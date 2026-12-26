import { json } from '@sveltejs/kit';
import {
	boolean,
	check,
	integer,
	maxValue,
	minValue,
	nullable,
	number,
	optional,
	pipe,
	strictObject
} from 'valibot';
import { REST_LIMITS_S } from '#lib/domain/exercise.js';
import { getDb } from '#lib/server/db/index.js';
import { setPrefs } from '#lib/server/db/prefs.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import { catalog } from '#lib/server/library.js';
import type { RequestHandler } from './$types';

const Change = pipe(
	strictObject({
		hidden: optional(nullable(boolean())),
		restS: optional(
			nullable(pipe(number(), integer(), minValue(REST_LIMITS_S.min), maxValue(REST_LIMITS_S.max)))
		)
	}),
	check((change) => Object.keys(change).length > 0)
);

export const PATCH: RequestHandler = async ({ params, request }) => {
	if (!catalog().has(params.id)) return apiError(404, 'Exercițiul nu există.');
	const body = await readBody(request, Change);
	if ('response' in body) return body.response;
	const stored = setPrefs(getDb(), params.id, body.data);
	notifyChanged();
	return json(stored);
};
