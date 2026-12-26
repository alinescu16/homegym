import { addDays, weekOf } from './day.js';
import type { EntryWithSets } from './log.js';

/** The days of this week on which each exercise has a set, in order, by exercise id. */
export function doneThisWeek(entries: EntryWithSets[], today: string): Map<string, string[]> {
	const monday = weekOf(today)[0];
	const days = new Map<string, Set<string>>();
	for (const { exerciseId, day, sets } of entries) {
		if (sets.length === 0 || day < monday || day > today) continue;
		days.set(exerciseId, (days.get(exerciseId) ?? new Set()).add(day));
	}
	return new Map([...days].map(([id, own]) => [id, [...own].sort()]));
}

const weekday = new Intl.DateTimeFormat('ro', { timeZone: 'UTC', weekday: 'long' });

/** "Făcut luni și miercuri"; today and yesterday come first: "Făcut azi, ieri și luni". */
export function doneText(days: string[], today: string): string {
	const near = [
		[today, 'azi'],
		[addDays(today, -1), 'ieri']
	];
	const names = [
		...near.filter(([day]) => days.includes(day)).map(([, name]) => name),
		...days
			.filter((day) => near.every(([one]) => one !== day))
			.map((day) => weekday.format(new Date(`${day}T00:00:00Z`)))
	];
	const last = names.pop();
	return `Făcut ${names.length ? `${names.join(', ')} și ${last}` : last}`;
}
