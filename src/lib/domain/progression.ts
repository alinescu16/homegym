import type { LogType } from './exercise.js';
import { countText, formatKg } from './format.js';
import { liveSets, type EntryWithSets, type LogSet } from './log.js';
import { firstWeight, nearestAtMost, type BuildableWeight } from './plates.js';

export type Suggestion = { weightG: number; targetReps: number; reason: string };

type Target = { targetLow: number; targetHigh: number };

const DAY_MS = 24 * 60 * 60_000;
/** After more than `days` without the exercise, this share of the last weight. */
const BREAKS = [
	{ days: 90, percent: 60 },
	{ days: 42, percent: 80 },
	{ days: 21, percent: 90 }
];
/** How many reps over the target a step up asks for, by how much heavier it is. */
const STEPS = [
	{ percent: 15, extra: 0 },
	{ percent: 25, extra: 2 },
	{ percent: 50, extra: 4 },
	{ percent: Infinity, extra: 8 }
];
/** Added each time the first try at the heavier weight failed. */
const EXTRA_AFTER_FAILURE = 2;
/** With nothing heavier to go to. */
const EXTRA_AT_THE_TOP = 3;
const MAX_REPS = 20;

/** `half`: at least half of the lowest target. One "to failure" without a number was real work too. */
type Lift = { weightG: number; reps: number | null; half: boolean };

function liftsOf(entry: EntryWithSets, targetLow: number, timed: boolean): Lift[] {
	const isHalf = ({ reps, durationMs, toFailure }: LogSet) => {
		const amount = timed ? durationMs && durationMs / 1000 : reps;
		return amount === null ? toFailure : amount >= targetLow / 2;
	};
	return (
		liveSets(entry.sets)
			// One that still runs says nothing yet.
			.filter((set) => set.startedAt === null || set.stoppedAt !== null)
			.flatMap((set) =>
				set.weightG === null
					? []
					: [{ weightG: set.weightG, reps: timed ? null : set.reps, half: isHalf(set) }]
			)
	);
}

const heaviest = (lifts: Lift[]): number | null =>
	lifts.length ? Math.max(...lifts.map(({ weightG }) => weightG)) : null;

/** The heaviest weight with real work; lighter sets were the warm-up. */
function mainWeight(lifts: Lift[]): number | null {
	return heaviest(lifts.filter(({ half }) => half));
}

/** The weight of the last time, for what has no next weight. */
export function lastWeight(
	history: EntryWithSets[],
	{ targetLow, logType }: { targetLow: number; logType: LogType }
): number | null {
	for (const entry of history) {
		const main = mainWeight(liftsOf(entry, targetLow, logType !== 'weight_reps'));
		if (main !== null) return main;
	}
	return null;
}

type Judged = {
	entry: EntryWithSets;
	/** Null when the time gives no weight to go on from. */
	main: { weightG: number; reps: (number | null)[] } | null;
	/** A weight that was too heavy to do even half of the target. */
	failedG: number | null;
};

/** Each time by its main weight, newest first. */
function judge(history: EntryWithSets[], targetLow: number): Judged[] {
	/** The main weight of the time before. */
	let baseG: number | null = null;
	const judged = history.toReversed().map((entry): Judged => {
		const lifts = liftsOf(entry, targetLow, false);
		const at = (weightG: number | null) =>
			weightG === null
				? null
				: {
						weightG,
						reps: lifts.filter((lift) => lift.weightG === weightG).map(({ reps }) => reps)
					};
		const real = mainWeight(lifts);
		const triedG = heaviest(lifts.filter(({ reps }) => reps !== null));
		let mainG = real;
		let failedG: number | null = null;
		if (triedG !== null && triedG > (real ?? -1)) {
			const isFirstTry = baseG === null || triedG > baseG;
			if (isFirstTry) failedG = triedG;
			// What is lighter than last time was only the warm-up for the heavy try.
			if (baseG === null) mainG = real ?? triedG;
			else if (real === null || real < baseG) mainG = isFirstTry ? null : triedG;
		}
		baseG = mainG ?? baseG;
		return { entry, main: at(mainG), failedG };
	});
	return judged.reverse();
}

/** First tries at `upG` that failed since it, or more, was last done, newest first. */
function failuresAt(judged: Judged[], fromG: number, upG: number): Judged[] {
	const failures: Judged[] = [];
	for (const time of judged) {
		const { main, failedG } = time;
		if (failedG !== null && failedG > fromG && failedG <= upG) failures.push(time);
		else if (main && main.weightG >= upG) break;
	}
	return failures;
}

/** What the last times ask for, before breaks are looked at. */
function progress(
	judged: Judged[],
	{ targetLow, targetHigh }: Target,
	weights: BuildableWeight[],
	lightestG: number
): Suggestion {
	const [last, before] = judged.filter(({ main }) => main !== null);
	const { weightG: lastG, reps } = last.main!;
	const stay = nearestAtMost(weights, lastG)!.weightG;
	const up = weights.find(({ weightG }) => weightG > lastG)?.weightG;
	const down = stepDown(weights, lastG, lightestG);
	const isHard = last.entry.feel === 'hard';
	const isMiss = (reps: (number | null)[]) =>
		reps.some((count) => count !== null && count < targetLow);

	if (isMiss(reps)) {
		const under = `sub ${countText(targetLow, 'repetare', 'repetări')}`;
		if (down !== undefined) {
			const lighter = (why: string) => ({
				weightG: down,
				targetReps: targetLow,
				reason: `${why} Coboară puțin.`
			});
			if (isHard) return lighter('Data trecută a fost prea greu.');
			if (last.failedG === lastG) return lighter(`Ai rămas mult ${under}.`);
			if (before && isMiss(before.main!.reps)) return lighter(`De două ori ${under}.`);
		}
		return { weightG: stay, targetReps: targetLow, reason: `Ai rămas ${under}. Mai încearcă.` };
	}

	const known = reps.filter((count) => count !== null);
	const lowest = known.length ? Math.min(...known) : null;
	if (isHard) {
		return {
			weightG: stay,
			targetReps: lowest ?? targetLow,
			reason: 'Data trecută a fost greu. Rămâi aici.'
		};
	}

	const reached = (goal: number) => reps.every((count) => count !== null && count >= goal);
	const over = (extra: number) => Math.max(targetHigh, Math.min(targetHigh + extra, MAX_REPS));
	const failures = up === undefined ? [] : failuresAt(judged, lastG, up);
	const step =
		up === undefined
			? EXTRA_AT_THE_TOP
			: STEPS.find(({ percent }) => (up / lastG - 1) * 100 <= percent + 1e-9)!.extra;
	const extra = step + failures.length * EXTRA_AFTER_FAILURE;
	const goal = over(extra);
	// No more than the cap can be asked, so what was done before the failure would be enough again.
	const isOld =
		failures.length > 0 &&
		targetHigh + extra >= MAX_REPS &&
		judged.indexOf(last) >= judged.indexOf(failures[0]);
	if (up !== undefined && isOld && reached(goal)) {
		return {
			weightG: stay,
			targetReps: goal,
			reason: `Mai fă o dată toate repetările: ${formatKg(up)} a fost prea greu.`
		};
	}
	if (up !== undefined && reached(goal)) {
		return { weightG: up, targetReps: targetLow, reason: 'Ai făcut toate repetările.' };
	}
	const most = reached(targetHigh) ? goal : targetHigh;
	const targetReps = lowest === null ? targetLow : Math.min(lowest + 1, most);
	const isMore = lowest !== null && targetReps > lowest;
	let reason = isMore ? 'Încă o repetare față de data trecută.' : 'Rămâi la greutatea asta.';
	if (isMore && up !== undefined && goal > targetHigh) {
		reason = failures.length
			? `Încă o repetare: ${formatKg(up)} a fost prea greu.`
			: `Încă o repetare: următoarea greutate, ${formatKg(up)}, e un pas mare.`;
	}
	return { weightG: stay, targetReps, reason };
}

/** The next lighter one that isn't below where the exercise begins. */
function stepDown(
	weights: BuildableWeight[],
	fromG: number,
	lightestG: number
): number | undefined {
	return weights.findLast(({ weightG }) => weightG < fromG && weightG >= lightestG)?.weightG;
}

/**
 * The weight and reps for a time that begins at `now`. `history`: the last times, newest
 * first, all with the bar in the number or all without. Null when nothing can be built.
 */
export function suggestNext(
	history: EntryWithSets[],
	target: Target,
	weights: BuildableWeight[],
	now: number
): Suggestion | null {
	const lightest = firstWeight(weights);
	if (!lightest) return null;
	const { targetLow } = target;
	const judged = judge(history, targetLow);
	const last = judged.find(({ main }) => main !== null);
	if (!last) {
		return {
			weightG: lightest.weightG,
			targetReps: targetLow,
			reason: 'Prima dată: începe ușor.'
		};
	}
	const lastG = last.main!.weightG;
	// Who trains with less than the first weight, such as an unweighed bar, may stay there.
	const lightestG = Math.min(lightest.weightG, nearestAtMost(weights, lastG)!.weightG);
	const next = progress(judged, target, weights, lightestG);

	const days = Math.floor((now - history[0].startedAt) / DAY_MS);
	const pause = BREAKS.find((each) => days > each.days);
	if (!pause) return next;

	const easedG = nearestAtMost(weights, (lastG * pause.percent) / 100)!.weightG;
	const weightG = Math.min(next.weightG, Math.max(easedG, lightestG));
	const long = countText(Math.floor(days / 7), 'săptămână', 'săptămâni');
	return {
		weightG,
		targetReps: targetLow,
		reason: `Pauză de ${long}, ${weightG < lastG ? 'o iei mai ușor' : 'reia cu puține repetări'}.`
	};
}

/** "Propunere: 45 kg × 8. Ai făcut toate repetările." */
export function suggestionText({ weightG, targetReps, reason }: Suggestion): string {
	return `Propunere: ${formatKg(weightG)} × ${targetReps}. ${reason}`;
}
