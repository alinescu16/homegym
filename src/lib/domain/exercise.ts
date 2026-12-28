import type { EquipmentId, Use } from './equipment.js';
import { countText } from './format.js';
import type { Load } from './plates.js';

export const LOG_TYPES = ['weight_reps', 'reps', 'time', 'weight_time', 'walk'] as const;
export type LogType = (typeof LOG_TYPES)[number];

export const MUSCLES = [
	'chest',
	'back',
	'shoulders',
	'neck',
	'biceps',
	'triceps',
	'forearms',
	'core',
	'pelvic',
	'quads',
	'hamstrings',
	'glutes',
	'calves'
] as const;
export type Muscle = (typeof MUSCLES)[number];

/** Those with a weekly aim and limits: the pelvic floor is trained lightly, and may be every day. */
export const LIMITED_MUSCLES: readonly Muscle[] = MUSCLES.filter((muscle) => muscle !== 'pelvic');

export const MUSCLE_LABELS: Record<Muscle, string> = {
	chest: 'Piept',
	back: 'Spate',
	shoulders: 'Umeri',
	neck: 'Gât',
	biceps: 'Biceps',
	triceps: 'Triceps',
	forearms: 'Antebrațe',
	core: 'Abdomen și trunchi',
	pelvic: 'Planșeu pelvin',
	quads: 'Coapse (față)',
	hamstrings: 'Coapse (spate)',
	glutes: 'Fesieri',
	calves: 'Gambe'
};

export const PATTERNS = [
	'push',
	'pull',
	'squat',
	'hinge',
	'core',
	'carry',
	'arms',
	'cardio',
	'mobility',
	'other'
] as const;
export type Pattern = (typeof PATTERNS)[number];

export const LEVELS = [1, 2, 3] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABELS: Record<Level, string> = {
	1: 'Pentru început',
	2: 'Mediu',
	3: 'Avansat'
};

/** The rest between sets that can be chosen, in seconds. */
export const REST_LIMITS_S = { min: 15, max: 300 };

/** The catalog alone, without what the user owns and prefers. */
export type Exercise = {
	id: string;
	name: string;
	styles: string[];
	gear: EquipmentId[];
	area: string;
	level: Level;
	hiddenByDefault: boolean;
	logType: LogType;
	load: Load;
	eachSide: boolean;
	sets: number;
	/** Reps, or seconds for `time`, `weight_time` and `walk`. */
	targetLow: number;
	targetHigh: number;
	restS: number;
	mainMuscles: Muscle[];
	helpMuscles: Muscle[];
	pattern: Pattern;
	heavy: boolean;
	explosive: boolean;
	countsSets: boolean;
	/** Exercises this one can stand in for when their gear is missing. */
	replaces: string[];
	dose: string;
	benefit: string;
	steps: string[];
	easier: string;
	harder: string;
	textLang: 'ro' | 'en';
	easierId: string | null;
	harderId: string | null;
};

export type ExerciseState = {
	hidden: boolean;
	/** The preference, or the default. */
	restS: number;
	defaultRestS: number;
	missing: EquipmentId[];
	use: Use;
};

export type ExerciseSummary = Omit<
	Exercise,
	| 'restS'
	| 'hiddenByDefault'
	| 'dose'
	| 'benefit'
	| 'steps'
	| 'easier'
	| 'harder'
	| 'textLang'
	| 'easierId'
	| 'harderId'
> &
	ExerciseState & {
		/** The address of its picture, where lists show it. */
		image?: string;
		/** That of its small video, only beside a picture. */
		video?: string;
	};

export type ExerciseDetail = Omit<Exercise, 'restS' | 'hiddenByDefault'> & ExerciseState;

/** Gear marked `rare` passes: whether something else fits is for the caller to say. */
export function isSuggestable(exercise: ExerciseState): boolean {
	return !exercise.hidden && exercise.missing.length === 0 && exercise.use !== 'never';
}

type Target = Pick<Exercise, 'logType' | 'targetLow' | 'targetHigh'>;

/** "5–8", "30–45 s", "20–60 min"; the numbers of reps stand alone, `last` is the larger. */
export function rangeText(
	{ logType, targetLow, targetHigh }: Target,
	last: (count: number) => string = String
): string {
	const counted = logType === 'weight_reps' || logType === 'reps';
	const inMinutes = !counted && targetLow >= 120 && targetLow % 60 === 0 && targetHigh % 60 === 0;
	const [low, high] = inMinutes ? [targetLow / 60, targetHigh / 60] : [targetLow, targetHigh];
	const end = counted ? last(high) : `${high} ${inMinutes ? 'min' : 's'}`;
	return low === high ? end : `${low}–${end}`;
}

/** "3 × 5–8 repetări", "2 × 30 s pe fiecare parte", "20–60 min" */
export function targetText({
	sets,
	eachSide,
	...target
}: Target & Pick<Exercise, 'sets' | 'eachSide'>): string {
	const range = rangeText(target, (count) => countText(count, 'repetare', 'repetări'));
	return `${sets === 1 ? '' : `${sets} × `}${range}${eachSide ? ' pe fiecare parte' : ''}`;
}
