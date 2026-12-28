import { addDays, dayOf, weekOf } from '#lib/domain/day.js';
import { LIMITED_MUSCLES } from '#lib/domain/exercise.js';
import { musclesIn } from '#lib/domain/plan-check.js';
import { weekNumbers } from '#lib/domain/progress.js';
import { dayCounts, volume } from '#lib/domain/rules.js';
import { readHistory } from '#lib/server/calendar.js';
import { getDb } from '#lib/server/db/index.js';
import { readDays } from '#lib/server/db/log.js';
import { readTop } from '#lib/server/db/progress.js';
import { getEnv } from '#lib/server/env.js';
import { listExercises } from '#lib/server/library.js';
import { logRules } from '#lib/server/rules.js';
import type { PageServerLoad } from './$types';

const TOP = 10;
const TOP_DAYS = 90;

export const load: PageServerLoad = ({ url, untrack }) => {
	const db = getDb();
	const now = Date.now();
	const today = dayOf(now, getEnv().tz);

	const week = weekOf(today);
	const weekBefore = week.map((day) => addDays(day, -7));
	const lately = readDays(db, weekBefore[0], today, now);

	const { before, limits, firstDay } = logRules(db, today, now);
	const musclesOf = musclesIn(new Map(listExercises(db).map((one) => [one.id, one])));
	const days = [
		...before,
		{ day: today, counts: dayCounts(lately.filter(({ day }) => day === today)) }
	];
	const sets = volume(
		days.filter(({ day }) => day > addDays(today, -7)).flatMap(({ counts }) => counts),
		musclesOf
	);

	return {
		...readHistory(db, { url, untrack }, today, now),
		firstDay,
		week: { now: weekNumbers(week, lately), before: weekNumbers(weekBefore, lately) },
		/** Over the last 7 days, the least worked first. */
		muscles: LIMITED_MUSCLES.map((muscle) => ({ muscle, sets: sets[muscle] })).sort(
			(a, b) => a.sets - b.sets
		),
		aim: limits.weekAim,
		top: readTop(db, addDays(today, -TOP_DAYS + 1), TOP)
	};
};
