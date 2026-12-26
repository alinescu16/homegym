import { redirect } from '@sveltejs/kit';
import { isDay } from '#lib/domain/day.js';
import type { RequestHandler } from './$types';

/** Links from before a day was shown on the first page. */
export const GET: RequestHandler = ({ params: { day } }) => {
	redirect(308, isDay(day) ? `/?zi=${day}` : '/');
};
