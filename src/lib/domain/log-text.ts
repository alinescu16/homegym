import { addDays } from './day.js';
import { rangeText, type ExerciseSummary, type LogType } from './exercise.js';
import { countText, formatClock, formatDay, formatKg } from './format.js';
import { liveSets, restAfter, type EntryWithSets, type LogSet, type Pace } from './log.js';
import type { PlanItem } from './plan.js';

export const PACE_LABELS: Record<Pace, string> = { easy: 'ușor', brisk: 'vioi' };

/** "30 s", "1:30 min", "35 min" */
export function durationText(ms: number): string {
	const total = Math.round(ms / 1000);
	if (total < 60) return `${total} s`;
	const seconds = total % 60;
	const minutes = (total - seconds) / 60;
	return `${minutes}${seconds ? `:${String(seconds).padStart(2, '0')}` : ''} min`;
}

const isTimed = (logType: LogType) =>
	logType === 'time' || logType === 'weight_time' || logType === 'walk';

/** The main number of a set: its time or its reps. */
function amount(set: LogSet, logType: LogType, reps: (count: number) => string): string {
	if (isTimed(logType))
		return set.durationMs === null ? 'fără durată' : durationText(set.durationMs);
	if (set.toFailure) return set.reps === null ? 'to failure' : `to failure (${set.reps})`;
	return set.reps === null ? 'fără repetări' : reps(set.reps);
}

function weight({ weightG }: { weightG: number | null }, barCounted: boolean): string | null {
	return weightG === null ? null : `${formatKg(weightG)}${barCounted ? '' : ' fără bară'}`;
}

const repsUnit = (last: number) =>
	countText(Math.max(last, 2), 'repetare', 'repetări').replace(/^\d+/, '');

/** Different sets with one weight, said once: "8, 7, 6 cu 80 kg", "12, 10 repetări"; else null. */
function listSets(sets: LogSet[], logType: LogType, barCounted: boolean): string | null {
	const timed = isTimed(logType);
	const counts = sets.map((set) => (timed ? set.durationMs : set.toFailure ? null : set.reps));
	const [{ weightG }] = sets;
	if (logType === 'walk' || counts.includes(null)) return null;
	if (sets.some((set) => set.weightG !== weightG)) return null;
	const amounts = sets.map((set) => amount(set, logType, String));
	if (amounts.every((text) => text === amounts[0])) return null;
	const grams = weight({ weightG }, barCounted);
	return amounts.join(', ') + (grams ? ` cu ${grams}` : timed ? '' : repsUnit(counts.at(-1)!));
}

/**
 * Neighbours that are the same, joined: "1 × 10 cu 40 kg, 2 × 8 cu 45 kg"; with one weight for
 * all, "8, 7, 6 cu 80 kg".
 */
export function groupSets({ sets, logType, barCounted }: EntryWithSets): string {
	const walk = logType === 'walk';
	const done = liveSets(sets).filter((set) => set.startedAt === null || set.stoppedAt !== null);
	if (done.length === 0) return '';
	const list = listSets(done, logType, barCounted);
	if (list !== null) return list;
	const groups: { text: string; count: number }[] = [];
	for (const set of done) {
		const grams = weight(set, barCounted);
		const text =
			amount(set, logType, String) +
			(grams === null ? '' : ` cu ${grams}`) +
			(walk && set.pace ? `, ${PACE_LABELS[set.pace]}` : '');
		const last = groups.at(-1);
		if (last?.text === text) last.count += 1;
		else groups.push({ text, count: 1 });
	}
	return groups
		.map(({ text, count }) => (walk && count === 1 ? text : `${count} × ${text}`))
		.join(walk ? '; ' : ', ');
}

/** One of the live sets: "10 repetări · 40 kg · 0:35 · pauză 1:52" */
export function setText({ sets, logType, barCounted }: EntryWithSets, index: number): string {
	const set = sets[index];
	const rest = restAfter(sets, index);
	return [
		amount(set, logType, (count) => countText(count, 'repetare', 'repetări')),
		weight(set, barCounted),
		logType === 'walk' && set.pace ? PACE_LABELS[set.pace] : null,
		!isTimed(logType) && set.durationMs !== null ? formatClock(set.durationMs) : null,
		rest === null ? null : `pauză ${formatClock(rest)}`
	]
		.filter((part) => part !== null)
		.join(' · ');
}

/** Of a plan: "3 × 8–10 · 40 kg", "3 × 30–45 s"; the walk, done once, is just "20–60 min" */
export function planItemText(
	item: PlanItem,
	{ logType, eachSide }: Pick<ExerciseSummary, 'logType' | 'eachSide'>,
	barCounted: boolean
): string {
	const range = rangeText({ logType, ...item });
	const target = logType === 'walk' && item.sets === 1 ? range : `${item.sets} × ${range}`;
	const grams = weight(item, barCounted);
	return `${target}${eachSide ? ' pe fiecare parte' : ''}${grams === null ? '' : ` · ${grams}`}`;
}

const weekday = new Intl.DateTimeFormat('ro', { timeZone: 'UTC', weekday: 'long' });

/** "Marți: 3 × 10 cu 40 kg"; the weekday is enough up to 6 days back. */
export function lastTimeText(entry: EntryWithSets, today: string): string {
	const { day } = entry;
	let label = formatDay(day, today);
	if (day < addDays(today, -1) && day >= addDays(today, -6)) {
		const name = weekday.format(new Date(`${day}T00:00:00Z`));
		label = name[0].toUpperCase() + name.slice(1);
	} else if (label !== 'Azi' && label !== 'Ieri') {
		// Without the weekday, which says little about a day long gone.
		label = label.slice(label.indexOf(', ') + 2);
	}
	return `${label}: ${groupSets(entry)}`;
}
