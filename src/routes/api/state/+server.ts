import { json } from '@sveltejs/kit';
import type { AppState, ExerciseInfo } from '#lib/domain/log.js';
import { getDb } from '#lib/server/db/index.js';
import { readLast, readOpen } from '#lib/server/db/log.js';
import { getSetting } from '#lib/server/db/settings.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const db = getDb();
	const exercises = listExercises(db).map(
		({
			id,
			name,
			restS,
			logType,
			pattern,
			countsSets,
			mainMuscles,
			helpMuscles
		}): [string, ExerciseInfo] => [
			id,
			{
				name,
				restS,
				long: logType === 'walk' || pattern === 'mobility',
				main: countsSets ? mainMuscles : [],
				help: countsSets ? helpMuscles : []
			}
		]
	);
	const open = readOpen(db, Date.now());
	const [openLast = null] = open
		? readLast(db, open.exerciseId, {
				barCounted: open.barCounted,
				before: open.startedAt,
				exceptId: open.id,
				limit: 1
			})
		: [];
	const state: AppState = {
		tz: getEnv().tz,
		open,
		openLast,
		exercises: Object.fromEntries(exercises),
		restSound: getSetting(db, 'restSound', true),
		serverNow: Date.now()
	};
	return json(state, { headers: { 'cache-control': 'no-store' } });
};
