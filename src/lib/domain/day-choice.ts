import { isDay } from './day.js';

/** Which day and which month the calendar shows; the address of the page keeps both. */

export const monthOf = (day: string) => day.slice(0, 7);

/** The day `wanted`, when it exists and has come; else today. */
export function chosenDay(wanted: string | null, today: string): string {
	return wanted && isDay(wanted) && wanted < today ? wanted : today;
}

/** The month `wanted`, when it exists and has begun; else that of the day. */
export function chosenMonth(wanted: string | null, day: string, today: string): string {
	return wanted && isDay(`${wanted}-01`) && wanted <= monthOf(today) ? wanted : monthOf(day);
}

/**
 * Empty for today in this month. Another month is always named: the page reads its data again only
 * when `luna` changes, and not for each day of the month that it has.
 */
export function choiceQuery(day: string, month: string, today: string): string {
	const query = new URLSearchParams();
	if (day !== today) query.set('zi', day);
	if (month !== monthOf(today) || month !== monthOf(day)) query.set('luna', month);
	return query.size ? `?${query}` : '';
}
