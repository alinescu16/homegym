import type { RouteId } from '$app/types';

/** Loaded ahead, so that a link works, or says what is wrong, while the laptop is away. */
export const PRELOADED_ROUTES: RouteId[] = [
	'/',
	'/adauga',
	'/completeaza',
	'/exercitii',
	'/exercitii/[id]',
	'/log/[entryId]',
	'/plan',
	'/plan/adauga',
	'/plan/favorite',
	'/progres',
	'/progres/[exerciseId]',
	'/setari',
	'/setari/claude',
	'/setari/date',
	'/setari/discuri',
	'/setari/echipament',
	'/setari/reguli'
];
