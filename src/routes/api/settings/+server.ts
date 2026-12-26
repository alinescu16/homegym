import { json } from '@sveltejs/kit';
import {
	boolean,
	check,
	integer,
	literal,
	maxValue,
	minValue,
	nullable,
	number,
	optional,
	pipe,
	strictObject
} from 'valibot';
import { dayOf } from '#lib/domain/day.js';
import { LIMIT_RANGES, type Limits } from '#lib/domain/rules.js';
import { getDb } from '#lib/server/db/index.js';
import { getSetting, setSetting } from '#lib/server/db/settings.js';
import { getEnv } from '#lib/server/env.js';
import { notifyChanged } from '#lib/server/events.js';
import { apiError, readBody } from '#lib/server/http.js';
import { getLimits, quietGrowth } from '#lib/server/rules.js';
import type { RequestHandler } from './$types';

const limit = (key: keyof Limits) => {
	const { min, max } = LIMIT_RANGES[key];
	return optional(pipe(number(), integer(), minValue(min), maxValue(max)));
};

const Settings = pipe(
	strictObject({
		restSound: optional(boolean()),
		useClaude: optional(boolean()),
		/** The warning of growing too fast was dismissed or followed: not again this week. */
		quietGrowth: optional(literal(true)),
		/** Null brings the first values back; one left out stays as it is. */
		limits: optional(
			nullable(
				strictObject({
					dayMax: limit('dayMax'),
					weekMax: limit('weekMax'),
					weekAim: limit('weekAim'),
					jumpPercent: limit('jumpPercent'),
					recoveryMax: limit('recoveryMax')
				})
			)
		)
	}),
	check((change) => Object.keys(change).length > 0)
);

export const PATCH: RequestHandler = async ({ request }) => {
	const body = await readBody(request, Settings);
	if ('response' in body) return body.response;
	const db = getDb();
	const { restSound, useClaude, quietGrowth: quiet, limits } = body.data;
	if (limits) {
		const { weekAim, weekMax } = { ...getLimits(db), ...limits };
		if (weekAim > weekMax) {
			return apiError(400, 'Ținta pe săptămână nu poate fi peste maxim.');
		}
	}
	if (restSound !== undefined) setSetting(db, 'restSound', restSound);
	if (useClaude !== undefined) setSetting(db, 'useClaude', useClaude);
	if (quiet) quietGrowth(db, dayOf(Date.now(), getEnv().tz));
	if (limits !== undefined) {
		// Only what was changed, so that new first values reach the rest.
		setSetting(db, 'limits', limits && { ...getSetting(db, 'limits', {}), ...limits });
	}
	notifyChanged();
	return json({
		...(restSound === undefined ? {} : { restSound }),
		...(useClaude === undefined ? {} : { useClaude }),
		...(quiet ? { quietGrowth: true } : {}),
		...(limits === undefined ? {} : { limits: getLimits(db) })
	});
};
