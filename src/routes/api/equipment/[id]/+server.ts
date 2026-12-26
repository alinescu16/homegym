import { json } from '@sveltejs/kit';
import { boolean, check, optional, picklist, pipe, strictObject } from 'valibot';
import { isEquipmentId } from '#lib/domain/equipment.js';
import { setEquipment } from '#lib/server/db/equipment.js';
import { getDb } from '#lib/server/db/index.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

const Change = pipe(
	strictObject({ owned: optional(boolean()), use: optional(picklist(['use', 'rare', 'never'])) }),
	check((change) => Object.keys(change).length > 0)
);

export const PATCH: RequestHandler = async ({ params, request }) => {
	if (!isEquipmentId(params.id)) return apiError(404, 'Echipamentul nu există.');
	const body = await readBody(request, Change);
	if ('response' in body) return body.response;
	const stored = setEquipment(getDb(), params.id, body.data);
	notifyChanged();
	return json(stored);
};
