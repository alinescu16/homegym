import { json } from '@sveltejs/kit';
import {
	array,
	check,
	integer,
	maxLength,
	maxValue,
	minValue,
	nonEmpty,
	nullable,
	number,
	pipe,
	strictObject,
	string,
	trim
} from 'valibot';
import { dayOf, isDay } from '#lib/domain/day.js';
import { MAX_ITEMS, MAX_NAME, MAX_REPS_TARGET, type PlanItem } from '#lib/domain/plan.js';
import { MAX_WEIGHT_G } from '#lib/domain/plates.js';
import { getDb } from '#lib/server/db/index.js';
import { deletePlan, writePlan } from '#lib/server/db/plans.js';
import { getEnv } from '#lib/server/env.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import { catalog } from '#lib/server/library.js';
import { isId } from '#lib/server/log-input.js';
import type { RequestHandler } from './$types';

const whole = (min: number, max: number) => pipe(number(), integer(), minValue(min), maxValue(max));

const REPS = { min: 1, max: MAX_REPS_TARGET };
const SECONDS = { min: 5, max: 4 * 60 * 60 };

/** The target in the unit of the exercise; an unknown exercise is refused later, by name. */
function hasGoodTarget({ exerciseId, targetLow, targetHigh }: PlanItem): boolean {
	const logType = catalog().get(exerciseId)?.logType ?? 'reps';
	const { min, max } = logType === 'reps' || logType === 'weight_reps' ? REPS : SECONDS;
	return min <= targetLow && targetLow <= targetHigh && targetHigh <= max;
}

const Item = pipe(
	strictObject({
		id: pipe(string(), check(isId)),
		exerciseId: pipe(string(), nonEmpty()),
		sets: whole(1, 10),
		targetLow: pipe(number(), integer()),
		targetHigh: pipe(number(), integer()),
		weightG: nullable(whole(0, MAX_WEIGHT_G))
	}),
	check(hasGoodTarget)
);

const Body = strictObject({
	day: nullable(pipe(string(), check(isDay))),
	name: nullable(pipe(string(), trim(), nonEmpty(), maxLength(MAX_NAME))),
	minutes: nullable(whole(1, 600)),
	items: pipe(array(Item), maxLength(MAX_ITEMS))
});

const badId = () => apiError(400, 'Datele trimise nu sunt corecte.');

export const PUT: RequestHandler = async ({ params, request }) => {
	if (!isId(params.id)) return badId();
	const body = await readBody(request, Body);
	if ('response' in body) return body.response;
	const now = Date.now();
	const written = writePlan(getDb(), params.id, body.data, dayOf(now, getEnv().tz), now);
	if (written.status === 400) return apiError(400, written.error);
	if (written.status === 409) {
		const { error, plan } = written;
		return json({ error, plan }, { status: 409 });
	}
	notifyChanged();
	return json(written.plan);
};

export const DELETE: RequestHandler = ({ params }) => {
	if (!isId(params.id)) return badId();
	if (!deletePlan(getDb(), params.id, Date.now())) return apiError(404, 'Planul nu există.');
	notifyChanged();
	return json({ id: params.id, removed: true });
};
