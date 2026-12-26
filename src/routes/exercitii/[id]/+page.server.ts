import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.js';
import { readLast } from '#lib/server/db/log.js';
import { getEnv } from '#lib/server/env.js';
import { getExercise } from '#lib/server/library.js';
import { mediaFor } from '#lib/server/media.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const db = getDb();
	const exercise = getExercise(db, params.id);
	if (!exercise) error(404);
	return {
		exercise,
		/** Of the easier and the harder one. */
		hiddenIds: [exercise.easierId, exercise.harderId].filter(
			(id) => id !== null && getExercise(db, id)?.hidden
		),
		media: mediaFor(exercise.id, getEnv().mediaDir),
		last: readLast(db, exercise.id, { limit: 3 })
	};
};
