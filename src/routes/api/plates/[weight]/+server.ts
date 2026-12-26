import { json } from '@sveltejs/kit';
import { integer, maxValue, minValue, number, pipe, strictObject } from 'valibot';
import { LIMITS_G, MAX_PLATE_COUNT, MAX_PLATE_SIZES } from '#lib/domain/plates.js';
import { getPlates, removePlate, setPlate } from '#lib/server/db/equipment.js';
import { getDb } from '#lib/server/db/index.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

const Body = strictObject({
	count: pipe(number(), integer(), minValue(0), maxValue(MAX_PLATE_COUNT))
});

/** The weight in the address, or null when no plate can weigh that. */
function plateWeight(text: string): number | null {
	const grams = /^\d{3,5}$/.test(text) ? Number(text) : NaN;
	const { min, max } = LIMITS_G.plate;
	return grams >= min && grams <= max && grams % 10 === 0 ? grams : null;
}

const badWeight = () => apiError(400, 'Un disc are între 0,1 și 50 kg.');

export const PUT: RequestHandler = async ({ params, request }) => {
	const weightG = plateWeight(params.weight);
	if (weightG === null) return badWeight();
	const body = await readBody(request, Body);
	if ('response' in body) return body.response;
	const db = getDb();
	const plates = getPlates(db);
	if (plates.length >= MAX_PLATE_SIZES && !plates.some((plate) => plate.weightG === weightG)) {
		return apiError(400, `Poți avea cel mult ${MAX_PLATE_SIZES} feluri de discuri.`);
	}
	const stored = setPlate(db, { weightG, count: body.data.count });
	notifyChanged();
	return json(stored);
};

export const DELETE: RequestHandler = ({ params }) => {
	const weightG = plateWeight(params.weight);
	if (weightG === null) return badWeight();
	removePlate(getDb(), weightG);
	notifyChanged();
	return json({ weightG, removed: true });
};
