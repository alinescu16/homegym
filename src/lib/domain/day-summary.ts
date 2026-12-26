import { countText, formatDate } from './format.js';
import { MUSCLES, type Muscle } from './exercise.js';
import { liveSets, type EntryWithSets } from './log.js';

export type DaySummary = {
	day: string;
	sets: number;
	minutes: number;
	kind: 'empty' | 'active' | 'full';
};

const UNKNOWN_SET_MS = 2 * 60_000;
/** From here on a day is full. */
export const FULL_MINUTES = 30;

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

/** From the first start to the last stop; without the clock, the durations or 2 minutes per set. */
export function entryMs(entry: EntryWithSets): number {
	const sets = liveSets(entry.sets);
	const starts = sets.flatMap(({ startedAt }) => startedAt ?? []);
	if (starts.length > 0) {
		const stops = sets.flatMap(({ startedAt, stoppedAt }) =>
			startedAt === null ? [] : (stoppedAt ?? [])
		);
		return Math.max(0, Math.max(...stops) - Math.min(...starts));
	}
	const durations = sets.flatMap(({ durationMs }) => durationMs ?? []);
	return durations.length > 0 ? sum(durations) : sets.length * UNKNOWN_SET_MS;
}

export function daySummary(day: string, entries: EntryWithSets[]): DaySummary {
	const own = entries.filter((entry) => entry.day === day && entry.deletedAt === null);
	const sets = sum(own.map((entry) => liveSets(entry.sets).length));
	if (sets === 0) return { day, sets, minutes: 0, kind: 'empty' };
	const minutes = Math.max(1, Math.round(sum(own.map(entryMs)) / 60_000));
	return { day, sets, minutes, kind: minutes >= FULL_MINUTES ? 'full' : 'active' };
}

/** "25 decembrie, 9 seturi, 41 min"; a day without sets has only its date. */
export function dayName({ day, sets, minutes }: DaySummary): string {
	const date = formatDate(day).split(', ')[1];
	return sets === 0 ? date : `${date}, ${countText(sets, 'set', 'seturi')}, ${minutes} min`;
}

/** Sets per main muscle, most first, then in the order of `MUSCLES`. */
export function muscleSets(
	entries: EntryWithSets[],
	main: (exerciseId: string) => Muscle[]
): { muscle: Muscle; sets: number }[] {
	const counts = new Map<Muscle, number>();
	for (const entry of entries) {
		const count = entry.deletedAt === null ? liveSets(entry.sets).length : 0;
		for (const muscle of main(entry.exerciseId)) {
			counts.set(muscle, (counts.get(muscle) ?? 0) + count);
		}
	}
	return MUSCLES.map((muscle) => ({ muscle, sets: counts.get(muscle) ?? 0 }))
		.filter(({ sets }) => sets > 0)
		.sort((a, b) => b.sets - a.sets);
}
