import { addDays, weekOf } from './day.js';
import { EQUIPMENT_LABELS } from './equipment.js';
import {
	LIMITED_MUSCLES,
	MUSCLES,
	type ExerciseSummary,
	type Muscle,
	type Pattern
} from './exercise.js';
import { formatKg } from './format.js';
import { liveSets, type EntryWithSets } from './log.js';
import type { Load } from './plates.js';

/** The checks that work without Claude. They only say something; nothing is ever blocked. */

export type Limits = {
	/** Sets per muscle. */
	dayMax: number;
	weekMax: number;
	weekAim: number;
	/** How much more than in the weeks before. */
	jumpPercent: number;
	/** Sets of a muscle on each of two days in a row. */
	recoveryMax: number;
};

export const DEFAULT_LIMITS: Limits = {
	dayMax: 10,
	weekMax: 20,
	weekAim: 10,
	jumpPercent: 60,
	recoveryMax: 5
};

export type SetCount = { exerciseId: string; sets: number };
export type DayCounts = { day: string; counts: SetCount[] };
/** Both lists are empty when the sets of the exercise aren't counted. */
export type MusclesOf = (exerciseId: string) => { main: Muscle[]; help: Muscle[] } | undefined;

export type WarningId =
	| 'day_too_much'
	| 'week_too_much'
	| 'too_fast'
	| 'no_recovery'
	| 'unbalanced'
	| 'wrong_order'
	| 'too_long'
	| 'missing_gear'
	| 'cold_start';

/** `exerciseIds`: the items of the plan that cause it; none when it is about the whole. */
export type Warning = { id: WarningId; text: string; exerciseIds: string[] };

export type PlannedExercise = {
	exercise: ExerciseSummary;
	sets: number;
	targetLow: number;
	targetHigh: number;
	weightG: number | null;
	/** How many of its sets are in the log. */
	logged: number;
	done: boolean;
};

export type RulesInput = {
	today: string;
	/** What was done, today included; days without sets may be left out. */
	days: DayCounts[];
	/** The oldest day with sets. */
	firstDay: string | null;
	limits: Limits;
	/** The Monday of the last week in which `too_fast` was dismissed or followed. */
	quietWeek?: string | null;
	musclesOf: MusclesOf;
	/** With it, what was done today can balance the plan. */
	patternOf?: (exerciseId: string) => Pattern | undefined;
	plan?: {
		minutes: number | null;
		items: PlannedExercise[];
		weights: Record<Load, number[]>;
	};
};

/** What the checks need from the laptop, for a page that knows the rest. */
export type LogRules = {
	limits: Limits;
	firstDay: string | null;
	quietWeek: string | null;
	/** Of the days before today that the checks look at, those with sets. */
	before: DayCounts[];
};

/** What the settings accept. */
export const LIMIT_RANGES: Record<keyof Limits, { min: number; max: number }> = {
	dayMax: { min: 1, max: 40 },
	weekMax: { min: 1, max: 100 },
	weekAim: { min: 1, max: 100 },
	jumpPercent: { min: 0, max: 200 },
	recoveryMax: { min: 1, max: 40 }
};

const SUBJECTS: Record<Muscle, { name: string; plural: boolean }> = {
	chest: { name: 'Pieptul', plural: false },
	back: { name: 'Spatele', plural: false },
	shoulders: { name: 'Umerii', plural: true },
	neck: { name: 'Gâtul', plural: false },
	biceps: { name: 'Bicepsul', plural: false },
	triceps: { name: 'Tricepsul', plural: false },
	forearms: { name: 'Antebrațele', plural: true },
	core: { name: 'Abdomenul', plural: false },
	pelvic: { name: 'Planșeul pelvin', plural: false },
	quads: { name: 'Coapsele (față)', plural: true },
	hamstrings: { name: 'Coapsele (spate)', plural: true },
	glutes: { name: 'Fesierii', plural: true },
	calves: { name: 'Gambele', plural: true }
};

const number = new Intl.NumberFormat('ro', { maximumFractionDigits: 1 });

/** "un set", "12 seturi", "20 de seturi", "10,5 seturi" */
function setsText(sets: number): string {
	if (sets === 1) return 'un set';
	const rest = sets % 100;
	const few = !Number.isInteger(sets) || sets === 0 || (rest >= 1 && rest <= 19);
	return `${number.format(sets)} ${few ? '' : 'de '}seturi`;
}

/** "Pieptul are 12 seturi", "Umerii au avut un set" */
export function muscleSentence(muscle: Muscle, kind: 'has' | 'had', sets: number): string {
	const { name, plural } = SUBJECTS[muscle];
	const verb = kind === 'has' ? (plural ? 'au' : 'are') : plural ? 'au avut' : 'a avut';
	return `${name} ${verb} ${setsText(sets)}`;
}

const HELP_SHARE = 0.5;

/** Sets per muscle: whole for the main ones, halves for those that help. */
export function volume(counts: SetCount[], musclesOf: MusclesOf): Record<Muscle, number> {
	const total = Object.fromEntries(MUSCLES.map((muscle) => [muscle, 0])) as Record<Muscle, number>;
	for (const { exerciseId, sets } of counts) {
		const muscles = musclesOf(exerciseId);
		for (const muscle of muscles?.main ?? []) total[muscle] += sets;
		for (const muscle of muscles?.help ?? []) total[muscle] += sets * HELP_SHARE;
	}
	return total;
}

/** The sets that are done, one row per exercise. */
export function dayCounts(entries: EntryWithSets[]): SetCount[] {
	const counts = new Map<string, number>();
	for (const { exerciseId, sets, deletedAt } of entries) {
		if (deletedAt !== null) continue;
		const done = liveSets(sets).filter((set) => set.startedAt === null || set.stoppedAt !== null);
		if (done.length) counts.set(exerciseId, (counts.get(exerciseId) ?? 0) + done.length);
	}
	return [...counts].map(([exerciseId, sets]) => ({ exerciseId, sets }));
}

/** What the plan still asks for. */
export function remainingSets(item: PlannedExercise): number {
	return item.done ? 0 : Math.max(0, item.sets - item.logged);
}

const SETUP_S = 60;
const REP_S = 4;

type Timed = Pick<PlannedExercise, 'exercise' | 'sets' | 'targetLow' | 'targetHigh'>;

/** About how long an item takes, with the middle of its target. */
export function itemSeconds({ exercise, sets, targetLow, targetHigh }: Timed): number {
	const { logType, eachSide, restS } = exercise;
	const perUnit = logType === 'weight_reps' || logType === 'reps' ? REP_S : 1;
	const work = ((targetLow + targetHigh) / 2) * perUnit * (eachSide ? 2 : 1);
	return SETUP_S + sets * work + (sets - 1) * restS;
}

export const planSeconds = (items: Timed[]) =>
	items.reduce((sum, item) => sum + itemSeconds(item), 0);

export function planMinutes(items: Timed[]): number {
	return Math.ceil(planSeconds(items) / 60);
}

/** The volume of the days `from` to `to` days before today, both included. */
function volumeOf({ today, days, musclesOf }: RulesInput, from: number, to: number) {
	const [first, last] = [addDays(today, -from), addDays(today, -to)];
	const inside = days.filter(({ day }) => day >= first && day <= last);
	return volume(
		inside.flatMap(({ counts }) => counts),
		musclesOf
	);
}

/** What each item of the plan still adds. */
function plannedVolume({ plan, musclesOf }: RulesInput) {
	return (plan?.items ?? []).map((item) => ({
		id: item.exercise.id,
		adds: volume([{ exerciseId: item.exercise.id, sets: remainingSets(item) }], musclesOf)
	}));
}

/** What was done plus what the plan still asks for, against the limits. */
function checkVolume(input: RulesInput): Warning[] {
	const { limits } = input;
	const today = volumeOf(input, 0, 0);
	const yesterday = volumeOf(input, 1, 1);
	const week = volumeOf(input, 6, 0);
	const planned = plannedVolume(input);

	const checks: {
		id: WarningId;
		/** Whether it is too much with `added` sets more than were done. */
		isOver: (muscle: Muscle, added: number) => boolean;
		text: (muscle: Muscle, added: number) => string;
	}[] = [
		{
			id: 'day_too_much',
			isOver: (muscle, added) => today[muscle] + added > limits.dayMax,
			text: (muscle, added) =>
				`${muscleSentence(muscle, 'has', today[muscle] + added)} azi, peste limita de ${limits.dayMax}.`
		},
		{
			id: 'week_too_much',
			isOver: (muscle, added) => week[muscle] + added > limits.weekMax,
			text: (muscle, added) =>
				`${muscleSentence(muscle, 'has', week[muscle] + added)} în ultimele 7 zile, peste limita de ${limits.weekMax}.`
		},
		{
			id: 'no_recovery',
			isOver: (muscle, added) =>
				yesterday[muscle] > limits.recoveryMax && today[muscle] + added > limits.recoveryMax,
			text: (muscle, added) =>
				`${muscleSentence(muscle, 'has', today[muscle] + added)} azi, după ${number.format(yesterday[muscle])} ieri.`
		}
	];

	return checks.flatMap(({ id, isOver, text }) =>
		LIMITED_MUSCLES.flatMap((muscle): Warning[] => {
			const all = planned.reduce((sum, { adds }) => sum + adds[muscle], 0);
			if (!isOver(muscle, all)) return [];
			let added = 0;
			// Over already without the plan: no item is to blame.
			const crossing = isOver(muscle, 0)
				? undefined
				: planned.find(({ adds }) => isOver(muscle, (added += adds[muscle])));
			return [{ id, text: text(muscle, all), exerciseIds: crossing ? [crossing.id] : [] }];
		})
	);
}

/** Below this many sets a week, doubling them says nothing. */
const ENOUGH_TO_COMPARE = 12;
/** Of the weeks with training, how many make the usual one. */
const USUAL_WEEKS = 3;
/** How far back they may be; after a longer absence there is nothing to compare with. */
const USUAL_WITHIN_WEEKS = 8;
/** How many days before today the checks may need. */
export const DAYS_BEFORE = USUAL_WITHIN_WEEKS * 7 + 6;
const MUSCLES_NAMED = 2;

/** One line for all muscles that get much more this week, Monday to Sunday, than usual. */
function checkGrowth(input: RulesInput): Warning[] {
	const { today, days, limits, musclesOf, quietWeek } = input;
	const monday = weekOf(today)[0];
	if (quietWeek === monday) return [];
	const between = (from: string, to: string) =>
		volume(
			days.filter(({ day }) => day >= from && day <= to).flatMap(({ counts }) => counts),
			musclesOf
		);
	const usual = Array.from({ length: USUAL_WITHIN_WEEKS }, (_, index) => {
		const first = addDays(monday, -7 * (index + 1));
		return between(first, addDays(first, 6));
	})
		.filter((week) => LIMITED_MUSCLES.some((muscle) => week[muscle] > 0))
		.slice(0, USUAL_WEEKS);
	if (usual.length < USUAL_WEEKS) return [];

	const week = between(monday, today);
	const day = between(today, today);
	const planned = plannedVolume(input);
	const grown = (items: typeof planned) =>
		LIMITED_MUSCLES.flatMap((muscle) => {
			const added = items.reduce((sum, { adds }) => sum + adds[muscle], 0);
			const sets = week[muscle] + added;
			const before = usual.reduce((sum, past) => sum + past[muscle], 0) / USUAL_WEEKS;
			const isOver =
				// Rested today: the advice is being followed.
				day[muscle] + added > 0 &&
				sets >= ENOUGH_TO_COMPARE &&
				sets * 100 >= before * (100 + limits.jumpPercent) - 1e-9;
			return isOver ? [{ muscle, sets, before }] : [];
		}).sort((a, b) => b.sets / b.before - a.sets / a.before || b.sets - a.sets);

	const all = grown(planned);
	if (all.length === 0) return [];
	const named = all.slice(0, MUSCLES_NAMED).map(({ muscle, sets, before }) => {
		const { name } = SUBJECTS[muscle];
		return `${name[0].toLowerCase()}${name.slice(1)} ${setsText(sets)} față de ${number.format(before)}`;
	});
	if (all.length > MUSCLES_NAMED) named.push('altele');
	const list =
		named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} și ${named.at(-1)}`;
	const crossing = grown([]).length
		? undefined
		: planned.find((_, index) => grown(planned.slice(0, index + 1)).length > 0);
	return [
		{
			id: 'too_fast',
			text: `Săptămâna asta faci mult peste obicei: ${list}.`,
			exerciseIds: crossing ? [crossing.id] : []
		}
	];
}

const ENOUGH_TO_BALANCE = 3;
const ENOUGH_TO_TIRE = 3;

function checkBalance({ today, days, patternOf, plan }: RulesInput): Warning[] {
	const counted = (plan?.items ?? []).filter(({ exercise }) => exercise.countsSets);
	if (counted.length < ENOUGH_TO_BALANCE) return [];
	const doneToday = days
		.filter(({ day }) => day === today)
		.flatMap(({ counts }) => counts)
		.filter(({ sets }) => sets > 0)
		.map(({ exerciseId }) => patternOf?.(exerciseId));
	const inPlan = counted.map(({ exercise }) => exercise.pattern);
	const lacks = (one: Pattern, other: Pattern) =>
		inPlan.includes(one) && !inPlan.includes(other) && !doneToday.includes(other);
	const warning = (text: string): Warning => ({ id: 'unbalanced', text, exerciseIds: [] });
	if (lacks('push', 'pull')) {
		return [warning('Ai numai împingeri. Adaugă și un exercițiu de tras.')];
	}
	if (lacks('pull', 'push')) {
		return [warning('Ai numai trageri. Adaugă și un exercițiu de împins.')];
	}
	return [];
}

/** Heavy and explosive work wants fresh muscles. What is done already can't be moved. */
function checkOrder({ musclesOf, plan }: RulesInput): Warning[] {
	const left = (plan?.items ?? []).filter((item) => remainingSets(item) > 0);
	const mainOf = (item: PlannedExercise) => musclesOf(item.exercise.id)?.main ?? [];
	return left.flatMap((item, index): Warning[] => {
		const { id, name, heavy, explosive, pattern } = item.exercise;
		if (!(heavy || explosive) || pattern === 'cardio') return [];
		const before = left.slice(0, index);
		const own = mainOf(item);
		const tiring = before
			.filter(({ exercise }) => !exercise.heavy && !exercise.explosive)
			.filter((other) => mainOf(other).some((muscle) => own.includes(muscle)))
			.reduce((sum, other) => sum + remainingSets(other), 0);
		const text =
			tiring >= ENOUGH_TO_TIRE
				? `Pune ${name} înaintea exercițiilor mai ușoare pentru aceiași mușchi.`
				: before.some(({ exercise }) => exercise.pattern === 'cardio')
					? `Pune ${name} înainte de cardio.`
					: null;
		return text ? [{ id: 'wrong_order', text, exerciseIds: [id] }] : [];
	});
}

function checkTime({ plan }: RulesInput): Warning[] {
	if (!plan || plan.minutes === null || planSeconds(plan.items) <= plan.minutes * 60) return [];
	const text = `Planul ține cam ${planMinutes(plan.items)} min, mai mult decât cele ${plan.minutes} alese.`;
	return [{ id: 'too_long', text, exerciseIds: [] }];
}

function checkGear({ plan }: RulesInput): Warning[] {
	return (plan?.items ?? []).flatMap(({ exercise, weightG, done }): Warning[] => {
		const { id, name, missing, load } = exercise;
		const warning = (text: string): Warning[] => [{ id: 'missing_gear', text, exerciseIds: [id] }];
		if (done) return [];
		if (missing.length) {
			const names = missing.map((gear) => EQUIPMENT_LABELS[gear]).join(', ');
			return warning(
				`Pentru ${name} îți ${missing.length === 1 ? 'lipsește' : 'lipsesc'}: ${names}.`
			);
		}
		if (weightG === null || plan!.weights[load].includes(weightG)) return [];
		return warning(`${name}: ${formatKg(weightG)} nu se poate face cu discurile tale.`);
	});
}

/** Everything worth saying on the day itself, in the order of the checks, then of the muscles. */
export function checkRules(input: RulesInput): Warning[] {
	return [checkVolume, checkGrowth, checkBalance, checkOrder, checkTime, checkGear].flatMap(
		(check) => check(input)
	);
}

const COLD_AFTER_MS = 60 * 60_000;

/** Before a heavy exercise, after an hour without sets. */
export function coldStart(
	exercise: Pick<ExerciseSummary, 'heavy'>,
	lastSetAt: number | null,
	now: number
): Warning | null {
	if (!exercise.heavy || (lastSetAt !== null && now - lastSetAt < COLD_AFTER_MS)) return null;
	return {
		id: 'cold_start',
		text: 'Începe cu câteva repetări doar cu bara.',
		exerciseIds: []
	};
}
