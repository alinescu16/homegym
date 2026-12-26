import type { DatabaseSync } from 'node:sqlite';
import { addDays, dayOf, weekOf } from '../domain/day.js';
import { chosenDay, chosenMonth, monthOf } from '../domain/day-choice.js';
import type { EntryWithSets } from '../domain/log.js';
import { readDays, readFirstDay } from './db/log.js';

/** What was done this week, for the marks in the list of exercises. */
export function readWeek(db: DatabaseSync, tz: string, now = Date.now()): EntryWithSets[] {
	const days = weekOf(dayOf(now, tz));
	return readDays(db, days[0], days[6], now);
}

/**
 * What the calendar of a page needs: the entries of the month it shows, with the weeks at its ends,
 * of the week of the chosen day and of this week. A change of the day alone doesn't ask for it
 * again (`untrack`): it is there already.
 */
export function readHistory(
	db: DatabaseSync,
	{ url, untrack }: { url: URL; untrack: <T>(read: () => T) => T },
	today: string,
	now: number
) {
	const day = untrack(() => chosenDay(url.searchParams.get('zi'), today));
	const month = chosenMonth(url.searchParams.get('luna'), day, today);
	const first = `${month}-01`;
	const ranges = [[addDays(first, -6), addDays(first, 36)]];
	for (const week of [weekOf(day), weekOf(today)]) {
		const isRead = ranges.some(([from, to]) => from <= week[0] && week[6] <= to);
		if (!isRead) ranges.push([week[0], week[6]]);
	}
	const entries = new Map<string, EntryWithSets>();
	for (const [from, to] of ranges) {
		for (const entry of readDays(db, from, to, now)) entries.set(entry.id, entry);
	}
	return {
		month,
		firstMonth: [monthOf(readFirstDay(db) ?? today), month, monthOf(day)].sort()[0],
		entries: [...entries.values()].sort((a, b) => a.startedAt - b.startedAt)
	};
}
