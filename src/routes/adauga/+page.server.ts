import { isDay } from '#lib/domain/day.js';
import { readWeek } from '#lib/server/calendar.js';
import { getDb } from '#lib/server/db/index.js';
import { readRecent } from '#lib/server/db/log.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import { withMedia } from '#lib/server/media.js';
import type { PageServerLoad } from './$types';

/** More than are shown: some may be hidden or miss their equipment. */
const RECENT = 30;

export const load: PageServerLoad = ({ url }) => {
	const day = url.searchParams.get('zi') ?? '';
	const db = getDb();
	return {
		library: withMedia(listExercises(db), getEnv().mediaDir),
		recent: readRecent(db, RECENT).map(({ exerciseId }) => exerciseId),
		week: readWeek(db, getEnv().tz),
		day: isDay(day) ? day : null
	};
};
