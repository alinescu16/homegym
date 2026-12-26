import { addDays, weekOf } from './day.js';
import { daySummary } from './day-summary.js';
import type { LogType } from './exercise.js';
import { liveSets, type EntryWithSets, type LogSet } from './log.js';
import type { Load } from './plates.js';
import { bestOf } from './records.js';

export type WeekNumbers = { activeDays: number; sets: number; minutes: number };

/** Of the days given, whatever else `entries` has. */
export function weekNumbers(days: string[], entries: EntryWithSets[]): WeekNumbers {
	const summaries = days.map((day) => daySummary(day, entries));
	const sum = (key: 'sets' | 'minutes') => summaries.reduce((total, one) => total + one[key], 0);
	return {
		activeDays: summaries.filter(({ kind }) => kind !== 'empty').length,
		sets: sum('sets'),
		minutes: sum('minutes')
	};
}

/** In days; `tot` is everything. */
export const RANGES = [30, 90, 365, 'tot'] as const;
export type Range = (typeof RANGES)[number];
/** The best set of a day, or all the weight lifted on it. */
export type Measure = 'best' | 'total';
/** In grams, reps or ms. For a walk the day is the Monday of its week. */
export type ChartPoint = {
	day: string;
	value: number;
	/** What was held for that time. */
	weightG?: number;
	/** The week that still goes on. */
	untilToday?: true;
};

/** Weight times reps, for both dumbbells and both sides; 0 when a number is missing. */
export function liftedG({ weightG, reps }: LogSet, load: Load, eachSide: boolean): number {
	return (weightG ?? 0) * (reps ?? 0) * (load === 'dumbbell_pair' ? 2 : 1) * (eachSide ? 2 : 1);
}

type PointOptions = {
	logType: LogType;
	measure: Measure;
	eachSide: boolean;
	/** The first day; a walk counts from the Monday of that week. */
	from: string;
	today: string;
};

/** Of the entries of one exercise; oldest first. */
export function chartPoints(entries: EntryWithSets[], options: PointOptions): ChartPoint[] {
	const { logType, measure, eachSide, from, today } = options;
	if (logType === 'walk') return walkPoints(entries, from, today);
	const inside = entries.filter(({ day }) => day >= from && day <= today);
	return [...Map.groupBy(inside, ({ day }) => day)]
		.flatMap(([day, own]): ChartPoint[] => {
			if (logType === 'weight_time') return longestHold(day, own);
			const value =
				measure === 'total' && logType === 'weight_reps'
					? own.reduce((sum, entry) => sum + totalG(entry, eachSide), 0)
					: bestValue(
							logType,
							own.flatMap(({ sets }) => sets)
						);
			return value ? [{ day, value }] : [];
		})
		.sort((a, b) => (a.day < b.day ? -1 : 1));
}

const stoppedSets = (entry: EntryWithSets) =>
	liveSets(entry.sets).filter(
		({ startedAt, stoppedAt }) => startedAt === null || stoppedAt !== null
	);

const totalG = (entry: EntryWithSets, eachSide: boolean) =>
	stoppedSets(entry).reduce((sum, set) => sum + liftedG(set, entry.load, eachSide), 0);

function bestValue(logType: LogType, sets: LogSet[]): number | null {
	const best = bestOf(logType, sets);
	return best && (best.weightG ?? best.reps ?? best.durationMs);
}

/** Of the same time, the one with more weight. */
function longestHold(day: string, entries: EntryWithSets[]): ChartPoint[] {
	const [longest] = entries
		.flatMap(stoppedSets)
		.sort(
			(a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0) || (b.weightG ?? 0) - (a.weightG ?? 0)
		);
	if (!longest?.durationMs) return [];
	const { durationMs: value, weightG } = longest;
	return [{ day, value, ...(weightG === null ? {} : { weightG }) }];
}

/** Every week from the first walk on, those without one too; none when the range has no walk. */
function walkPoints(entries: EntryWithSets[], from: string, today: string): ChartPoint[] {
	const weeks = new Map<string, number>();
	for (const entry of entries) {
		const ms = stoppedSets(entry).reduce((sum, { durationMs }) => sum + (durationMs ?? 0), 0);
		const monday = weekOf(entry.day)[0];
		if (ms > 0) weeks.set(monday, (weeks.get(monday) ?? 0) + ms);
	}
	const first = [...weeks.keys()].sort()[0];
	if (first === undefined) return [];
	const start = weekOf(from)[0];
	const points: ChartPoint[] = [];
	for (let day = first > start ? first : start; day <= today; day = addDays(day, 7)) {
		const value = weeks.get(day) ?? 0;
		points.push({ day, value, ...(addDays(day, 6) >= today ? { untilToday: true } : {}) });
	}
	return points.some(({ value }) => value > 0) ? points : [];
}
