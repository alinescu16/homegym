import type { AdviceDraft, Allowed } from './advice.js';
import { LIMITED_MUSCLES, MUSCLES, type Muscle, type Pattern } from './exercise.js';
import { itemSeconds, muscleSentence, volume, type Limits } from './rules.js';

/** Exercises that complete the day, chosen without Claude. */

const MIN_SETS = 2;
const MAIN_PATTERNS: Pattern[] = ['push', 'pull', 'squat', 'hinge'];

type Candidate = Allowed & {
	sets: number;
	seconds: number;
	/** The main muscle that lacks most. */
	muscle: Muscle;
	/** The most important reason first; the smallest wins. */
	rank: number[];
};

/** Heavy work wants fresh muscles, the core holds everything else. */
function place({ exercise: { heavy, explosive, pattern } }: Allowed): number {
	if (heavy) return 0;
	if (explosive) return 1;
	return pattern === 'core' ? 3 : 2;
}

function compare(a: number[], b: number[]): number {
	const at = a.findIndex((value, index) => value !== b[index]);
	return at === -1 ? 0 : a[at] - b[at];
}

/** `week`, `day` and `patterns`: what was done and what the plan still asks for. */
export function completeByRules({
	minutes,
	most,
	allowed,
	week,
	day,
	patterns,
	familiar,
	limits
}: {
	minutes: number;
	/** How many exercises at most. */
	most: number;
	/** Without those of the plan and those done today. */
	allowed: Allowed[];
	week: Record<Muscle, number>;
	day: Record<Muscle, number>;
	patterns: Pattern[];
	/** Done at least once before. */
	familiar: ReadonlySet<string>;
	limits: Limits;
}): AdviceDraft[] {
	const possible = allowed.filter(
		({ exercise: { id, countsSets, level, explosive } }) =>
			countsSets && ((level < 3 && !explosive) || familiar.has(id))
	);
	const picks: Candidate[] = [];
	const [weekNow, dayNow] = [{ ...week }, { ...day }];
	let left = minutes * 60;

	const addsOf = ({ exercise }: Allowed, sets: number) =>
		volume([{ exerciseId: exercise.id, sets }], () => ({
			main: exercise.mainMuscles,
			help: exercise.helpMuscles
		}));

	const judge = (one: Allowed): Candidate | null => {
		const { exercise } = one;
		if (picks.some((pick) => pick.exercise.pattern === exercise.pattern)) return null;
		const missing = (muscle: Muscle) => limits.weekAim - weekNow[muscle];
		const [muscle] = exercise.mainMuscles
			.filter((one) => LIMITED_MUSCLES.includes(one))
			.sort((a, b) => missing(b) - missing(a));
		if (muscle === undefined || missing(muscle) <= 0) return null;

		const secondsOf = (sets: number) => itemSeconds({ ...exercise, exercise, sets });
		let { sets } = exercise;
		while (sets > MIN_SETS && secondsOf(sets) > left) sets -= 1;
		if (secondsOf(sets) > left) return null;

		const adds = addsOf(one, sets);
		const isTooMuch = LIMITED_MUSCLES.some(
			(m) => adds[m] > 0 && dayNow[m] + adds[m] > limits.dayMax
		);
		if (isTooMuch) return null;
		const filled = LIMITED_MUSCLES.reduce(
			(sum, m) => sum + Math.min(adds[m], Math.max(0, missing(m))),
			0
		);
		const rank = [
			Number(exercise.use === 'rare'),
			Number(!MAIN_PATTERNS.includes(exercise.pattern)),
			-missing(muscle),
			exercise.level,
			-filled
		];
		return { ...one, sets, seconds: secondsOf(sets), muscle, rank };
	};

	while (picks.length < most) {
		let candidates = possible.map(judge).filter((each) => each !== null);
		const has = (pattern: Pattern) =>
			patterns.includes(pattern) || picks.some(({ exercise }) => exercise.pattern === pattern);
		if (has('push') !== has('pull')) {
			const side = has('push') ? 'pull' : 'push';
			const balancing = candidates.filter(({ exercise }) => exercise.pattern === side);
			if (balancing.length) candidates = balancing;
		}
		// Stable: what is equal stays in the order of the catalog.
		const [best] = candidates.sort((a, b) => compare(a.rank, b.rank));
		if (!best) break;
		picks.push(best);
		left -= best.seconds;
		const adds = addsOf(best, best.sets);
		for (const muscle of MUSCLES) {
			weekNow[muscle] += adds[muscle];
			dayNow[muscle] += adds[muscle];
		}
	}

	return picks
		.sort((a, b) => place(a) - place(b))
		.map(({ exercise, sets, suggestedG, muscle }) => ({
			action: 'add',
			exerciseId: exercise.id,
			withExerciseId: null,
			sets,
			targetLow: exercise.targetLow,
			targetHigh: exercise.targetHigh,
			weightG: suggestedG,
			reason: `${muscleSentence(muscle, 'has', week[muscle])} săptămâna asta, sub ținta de ${limits.weekAim}.`
		}));
}

/** Why there is nothing to propose; `trained` are the muscles that some exercise here works. */
export function nothingText(
	week: Record<Muscle, number>,
	limits: Limits,
	trained: Iterable<Muscle>
): string {
	const wanted = new Set(trained);
	return LIMITED_MUSCLES.every((muscle) => !wanted.has(muscle) || week[muscle] >= limits.weekAim)
		? 'Săptămâna asta ai lucrat destul fiecare mușchi. Odihna e și ea antrenament.'
		: 'Nu am găsit un exercițiu potrivit pentru timpul și limitele de azi.';
}
