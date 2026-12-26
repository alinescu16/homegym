import { json } from '@sveltejs/kit';
import {
	check,
	integer,
	is,
	maxValue,
	minValue,
	multipleOf,
	nullable,
	number,
	optional,
	picklist,
	pipe,
	strictObject
} from 'valibot';
import { LIMITS_G } from '#lib/domain/plates.js';
import { setBar } from '#lib/server/db/equipment.js';
import { getDb } from '#lib/server/db/index.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

const Id = picklist(['olympic', 'z', 'dumbbell']);

const grams = ({ min, max }: { min: number; max: number }) =>
	optional(nullable(pipe(number(), integer(), minValue(min), maxValue(max), multipleOf(10))));

const Change = pipe(
	strictObject({ weightG: grams(LIMITS_G.bar), maxPerEndG: grams(LIMITS_G.perEnd) }),
	check((change) => Object.keys(change).length > 0)
);

export const PATCH: RequestHandler = async ({ params, request }) => {
	if (!is(Id, params.id)) return apiError(404, 'Bara nu există.');
	const body = await readBody(request, Change);
	if ('response' in body) return body.response;
	const stored = setBar(getDb(), params.id, body.data);
	notifyChanged();
	return json(stored);
};
