import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import { getDb } from '#lib/server/db/index.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import type { PageServerLoad } from './$types';

// A few, so that the page stays short.
const SHOWN = ['squat', 'goblet', 'floorpress', 'pushup', 'plank', 'calf'];

export const load: PageServerLoad = ({ url }) => {
	if (!dev && !getEnv().devUi) error(404);
	return {
		hideTabs: url.searchParams.get('tabs') === '0',
		library: listExercises(getDb()).filter(({ id }) => SHOWN.includes(id))
	};
};
