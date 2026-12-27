import {
	array,
	check,
	nonEmpty,
	nullish,
	number,
	object,
	picklist,
	pipe,
	safeParse,
	string,
	trim,
	type InferOutput
} from 'valibot';
import type { ExerciseSummary } from './exercise.js';
import { MAX_ITEMS, MAX_REPS_TARGET, type PlanInput, type PlanItem } from './plan.js';
import type { Warning } from './rules.js';

/** What Claude, or the rules in its place, propose for the plan of today. */

/** `review`: changes to the plan. `complete`: exercises for the rest of the day. `session`: a whole one. */
export type AdviceKind = 'review' | 'complete' | 'session';
export const ADVICE_ACTIONS = ['add', 'remove', 'swap', 'move'] as const;
export type AdviceAction = (typeof ADVICE_ACTIONS)[number];

/**
 * `swap`: `exerciseId` goes, `withExerciseId` comes, with these sets. `move`: before
 * `withExerciseId`. `add`: at the end, or before `withExerciseId` when a session has one.
 */
export type AdviceDraft = {
	action: AdviceAction;
	exerciseId: string;
	withExerciseId: string | null;
	sets: number | null;
	targetLow: number | null;
	targetHigh: number | null;
	weightG: number | null;
	reason: string;
};
export type AdviceItem = AdviceDraft & { id: string; status: 'open' | 'accepted' | 'dismissed' };

export type Advice = {
	id: string;
	kind: AdviceKind;
	day: string;
	createdAt: number;
	finishedAt: number | null;
	status: 'pending' | 'ok' | 'failed' | 'cancelled';
	source: 'claude' | 'rules' | null;
	minutes: number | null;
	verdict: string | null;
	/** Why Claude gave no answer, in a sentence. */
	error: string | null;
	items: AdviceItem[];
};

/** The exercise that a change brings into the plan. */
export const incomingId = ({ action, exerciseId, withExerciseId }: AdviceDraft): string | null =>
	action === 'add' ? exerciseId : action === 'swap' ? withExerciseId : null;

/** Without what is still proposed of the exercises hidden since: shown again, they are back. */
export const withoutHidden = (
	items: AdviceItem[],
	isHidden: (id: string) => boolean
): AdviceItem[] =>
	items.filter((item) => item.status !== 'open' || !isHidden(incomingId(item) ?? ''));

/** An exercise that may be proposed. */
export type Allowed = {
	exercise: ExerciseSummary;
	/** The heaviest that may be proposed; null when it is done without a weight. */
	suggestedG: number | null;
	/** What can be built, ascending. */
	weights: number[];
};

export const ADVICE_MINUTES = [10, 20, 40, 60, 90] as const;
export const MAX_VERDICT = 200;
export const MAX_REASON = 160;
export const MAX_CHANGES: Record<AdviceKind, number> = {
	review: 3,
	complete: 8,
	session: 10
};
const MAX_SETS = 6;

const text = (max: number) =>
	pipe(
		string(),
		trim(),
		nonEmpty(),
		// By characters, as the schema given to Claude counts them.
		check((value) => [...value].length <= max)
	);
const amount = nullish(number(), null);
const Proposal = object({
	action: picklist(ADVICE_ACTIONS),
	exerciseId: string(),
	withExerciseId: nullish(string(), null),
	sets: amount,
	targetLow: amount,
	targetHigh: amount,
	weightKg: amount,
	reason: text(MAX_REASON)
});
type Proposal = InferOutput<typeof Proposal>;
const Answer = object({ verdict: text(MAX_VERDICT), items: array(Proposal) });

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Half to one and a half times the usual, whole reps or round seconds. */
function targets(
	{ logType, targetLow, targetHigh }: ExerciseSummary,
	{ targetLow: askedLow, targetHigh: askedHigh }: Proposal
): Pick<PlanItem, 'targetLow' | 'targetHigh'> {
	const low = askedLow ?? targetLow;
	const high = askedHigh ?? targetHigh;
	if (low > high) return { targetLow, targetHigh };
	const isReps = logType === 'reps' || logType === 'weight_reps';
	const step = isReps ? 1 : logType === 'walk' ? 60 : 5;
	const min = Math.max(step, Math.ceil(targetLow / 2 / step) * step);
	const most = Math.floor((targetHigh * 1.5) / step) * step;
	const max = isReps ? Math.min(most, MAX_REPS_TARGET) : most;
	const fit = (value: number) => clamp(Math.round(value / step) * step, min, max);
	return { targetLow: fit(low), targetHigh: fit(high) };
}

/** What can be built, not above what is asked nor above the suggestion. */
function weight({ suggestedG, weights }: Allowed, kg: number | null): number | null {
	if (suggestedG === null || weights.length === 0) return null;
	const asked = kg === null ? Infinity : Math.round(kg * 1000);
	if (asked >= suggestedG) return suggestedG;
	// 0 kg is a bar nobody has weighed.
	const real = weights.filter((grams) => grams > 0 && grams <= suggestedG);
	return real.findLast((grams) => grams <= asked) ?? real[0] ?? suggestedG;
}

function dose(allowed: Allowed, proposal: Proposal) {
	const { exercise } = allowed;
	return {
		sets: clamp(Math.round(proposal.sets ?? exercise.sets), 1, MAX_SETS),
		...targets(exercise, proposal),
		weightG: weight(allowed, proposal.weightKg)
	};
}

const NO_DOSE = { sets: null, targetLow: null, targetHigh: null, weightG: null };

/**
 * What of an answer can be used, made safe; null when nothing can. `done` holds the
 * exercises of the plan that are finished.
 */
export function checkAnswer(
	kind: AdviceKind,
	answer: unknown,
	{
		allowed,
		plan,
		done
	}: {
		allowed: ReadonlyMap<string, Allowed>;
		plan: PlanItem[];
		done: string[];
	}
): { verdict: string; items: AdviceDraft[] } | null {
	const parsed = safeParse(Answer, answer);
	if (!parsed.success || parsed.output.items.length > MAX_CHANGES[kind]) return null;
	const { verdict, items } = parsed.output;
	const onlyAdds = kind !== 'review';

	const planned = new Set(plan.map(({ exerciseId }) => exerciseId));
	const isOpen = (id: string) => planned.has(id) && !done.includes(id);
	/** Those that a change is about already, and those that something is moved before. */
	const changed = new Set<string>();
	const leaving = new Set<string>();
	const anchors = new Set<string>();

	const drafts = items.flatMap((item): AdviceDraft[] => {
		const { action, exerciseId, withExerciseId, reason } = item;
		const draft: AdviceDraft = { action, exerciseId, withExerciseId: null, ...NO_DOSE, reason };
		const incoming = action === 'add' ? exerciseId : action === 'swap' ? withExerciseId : null;
		const known = incoming === null ? undefined : allowed.get(incoming);
		if (onlyAdds && action !== 'add') return [];
		const before = kind === 'session' && action === 'add' && withExerciseId !== null;
		if (action === 'add' || action === 'swap') {
			if (!known) return [];
			if (planned.has(incoming!) || changed.has(incoming!)) return [];
		}
		if (action !== 'add') {
			if (!isOpen(exerciseId) || changed.has(exerciseId)) return [];
			if (action !== 'move' && anchors.has(exerciseId)) return [];
		}
		if (action === 'move') {
			if (withExerciseId === null || withExerciseId === exerciseId) return [];
			if (!isOpen(withExerciseId) || leaving.has(withExerciseId)) return [];
			anchors.add(withExerciseId);
		}
		if (before && isOpen(withExerciseId)) draft.withExerciseId = withExerciseId;
		changed.add(exerciseId);
		if (incoming !== null) changed.add(incoming);
		if (action === 'remove' || action === 'swap') leaving.add(exerciseId);
		return [
			{
				...draft,
				...(action === 'swap' || action === 'move' ? { withExerciseId } : {}),
				...(known ? dose(known, item) : {})
			}
		];
	});
	// "Nothing to change" is an opinion; changes that all make no sense are not.
	if (drafts.length === 0 && (onlyAdds || items.length > 0)) return null;
	return { verdict, items: kind === 'session' ? drafts.slice(0, MAX_ITEMS - plan.length) : drafts };
}

/** The plan with a change; null when it no longer fits. */
export function applyAdvice(
	plan: PlanInput,
	item: AdviceDraft,
	newId: () => string,
	done: string[]
): PlanInput | null {
	const { items } = plan;
	const { action, exerciseId, withExerciseId, sets, targetLow, targetHigh, weightG } = item;
	const indexOf = (id: string | null) => items.findIndex((each) => each.exerciseId === id);
	const at = indexOf(exerciseId);
	const incoming = (id: string): PlanItem[] | null =>
		indexOf(id) !== -1 || sets === null || targetLow === null || targetHigh === null
			? null
			: [{ id: newId(), exerciseId: id, sets, targetLow, targetHigh, weightG }];

	if (action === 'add') {
		const added = items.length < MAX_ITEMS && incoming(exerciseId);
		if (!added) return null;
		const before = done.includes(withExerciseId ?? '') ? -1 : indexOf(withExerciseId);
		return { ...plan, items: items.toSpliced(before === -1 ? items.length : before, 0, ...added) };
	}
	if (at === -1 || done.includes(exerciseId)) return null;
	const without = items.toSpliced(at, 1);
	if (action === 'remove') return { ...plan, items: without };
	if (withExerciseId === null) return null;
	if (action === 'swap') {
		const added = incoming(withExerciseId);
		return added && { ...plan, items: items.toSpliced(at, 1, ...added) };
	}
	const before = without.findIndex((each) => each.exerciseId === withExerciseId);
	if (before === -1 || done.includes(withExerciseId)) return null;
	return { ...plan, items: without.toSpliced(before, 0, items[at]) };
}

/** What the rules would say of the plan with every open change, and don't say of it now. */
export function adviceWarnings(
	plan: PlanInput,
	items: AdviceItem[],
	check: (plan: PlanInput) => Warning[]
): Warning[] {
	const changed = items
		.filter(({ status }) => status === 'open')
		.reduce((next, item) => applyAdvice(next, item, () => item.id, []) ?? next, plan);
	if (changed === plan) return [];
	const known = new Set(check(plan).map(({ id, text }) => `${id} ${text}`));
	return check(changed).filter(({ id, text }) => !known.has(`${id} ${text}`));
}
