import { untrack } from 'svelte';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { dismissToast, dismissUndos, showUndo } from '#lib/components/ui/toasts.js';
import { atTime, timeOf } from '#lib/domain/day.js';
import type { LogType } from '#lib/domain/exercise.js';
import {
	correctDuration,
	isStale,
	liveSets,
	type EntryChanges,
	type EntryWithSets,
	type LogPageData,
	type LogPlan,
	type LogSet,
	type Pace,
	type SetChanges
} from '#lib/domain/log.js';
import {
	logState,
	planDone,
	presetPace,
	presetReps,
	presetWeight,
	repsChanges,
	repsValue,
	startTime,
	type LogState
} from '#lib/domain/logging.js';
import { bestOf, mergeBest, recordSet } from '#lib/domain/records.js';
import type { Suggestion } from '#lib/domain/progression.js';
import { coldStart, type Warning } from '#lib/domain/rules.js';
import { now } from './clock.js';
import { log } from './log.svelte.js';
import { unlockSound } from './signal.js';
import { dayHref, logHref } from './start.js';

/** `day` is a past one that is being filled in, which has no clock. */
type LogPage = { id: string; data: LogPageData; day: string | null };

/** The finished set whose rest was cut short; the bar and the signal need it too. */
export const restSkips = $state<{ id: string | null }>({ id: null });

/** The clock of the entry under way, for the pages that only lead to it. */
export function openClock(): { kind: 'set' | 'rest'; since: number | null } | null {
	// Never stale here: only its own page asks about that.
	const state = logState(log.open, {
		review: false,
		long: true,
		lookedAt: 0,
		skippedId: restSkips.id
	});
	if (state.kind === 'running') return { kind: 'set', since: state.set.startedAt };
	if (state.kind === 'resting') return { kind: 'rest', since: state.after.stoppedAt };
	return null;
}

const DEFAULT_REST_S = 90;
/** What a forgotten set of reps probably took. */
const REPS_SET_MS = 30_000;
const SAVED_AFTER_MS = 700;
const SAVED_FOR_MS = 2500;

const countsReps = (logType: LogType) => logType === 'weight_reps' || logType === 'reps';
const hasWeight = (logType: LogType) => logType === 'weight_reps' || logType === 'weight_time';

/** What a set should take, when it has to be guessed. */
const targetMsOf = (logType: LogType, targetLow: number | null) =>
	countsReps(logType) ? REPS_SET_MS : (targetLow ?? 0) * 1000;
const durationUnitOf = (logType: LogType) => (logType === 'walk' ? 'minutes' : 'seconds');

/** How long a forgotten set took, or what to do with it. */
type StaleAnswer = number | 'unknown' | 'delete';

/** The changes that end a forgotten set. */
function staleTimes(set: LogSet, answer: number | 'unknown', at: number): SetChanges {
	if (answer !== 'unknown') return correctDuration(set, answer, at);
	return { stoppedAt: set.startedAt ?? at, durationMs: null };
}

/** The clock may have been corrected since the start. */
function stopTimes(set: LogSet, at: number): SetChanges {
	const startedAt = set.startedAt ?? at;
	const stoppedAt = Math.max(at, startedAt);
	return { stoppedAt, durationMs: stoppedAt - startedAt };
}

/** The set of another exercise that runs when Start is pressed. */
export type OtherSet = {
	entry: EntryWithSets;
	set: LogSet;
	/** Forgotten, so its time has to be asked. */
	stale: boolean;
	targetMs: number;
	durationUnit: 'minutes' | 'seconds';
};

/** What the wheels of the exercise begun here open at, which offline nobody else knows. */
let begun: { id: string; last: LogSet[]; suggested: number | null } | null = null;

/** What the wheels of a set that runs elsewhere stand on. */
function valuesOf({ entry, set }: OtherSet): SetChanges {
	const before = entry.sets.slice(0, entry.sets.indexOf(set));
	const { openLast } = page.data;
	const own = begun?.id === entry.id ? begun : null;
	const last = own?.last ?? (openLast?.exerciseId === entry.exerciseId ? openLast.sets : []);
	const reps = presetReps(before, last, entry.targetLow, own?.suggested);
	return {
		...(countsReps(entry.logType) ? repsChanges(reps) : {}),
		...(entry.logType === 'walk' ? { pace: presetPace(before, last) } : {})
	};
}

/** What the logging page shows and does. Made once by the page, whose id can change. */
export class Logging {
	#page: () => LogPage;
	#clockless = $state(false);
	#finishing = $state(false);
	#when = $state<number | null>(null);
	/** Chosen for the next set, and not written anywhere yet. */
	#reps = $state<string | null>(null);
	#failureReps = $state<number | null>(null);
	#durationMs = $state<number | null>(null);
	#weightG = $state<number | null>(null);
	#pace = $state<Pace | null>(null);
	/** Whether the entry was already finished when it was opened; decided once per id. */
	#review = $state.raw<{ id: string; value: boolean } | null>(null);
	#lookedAt = $state(now());
	/** The entry begun from one that had ended, until the address is its own. */
	#next = $state<{ id: string; startedAt: number } | null>(null);
	/** The set whose reps were chosen by hand; Stop only guesses them. */
	#confirmedId = $state<string | null>(null);
	#opening = $state(false);
	#other = $state.raw<OtherSet | null>(null);
	#saved = $state(false);
	#savedTimer: ReturnType<typeof setTimeout> | undefined;
	#savedToast: string | undefined;

	constructor(current: () => LogPage) {
		this.#page = current;
		$effect.pre(() => {
			void this.id;
			untrack(() => this.#reset());
		});
		$effect.pre(() => {
			const { id } = this;
			if (!log.ready || this.#review?.id === id) return;
			this.#review = { id, value: untrack(() => this.#isFinished) };
		});
		$effect(() => {
			const look = () => {
				if (document.visibilityState === 'visible') this.#lookedAt = now();
			};
			document.addEventListener('visibilitychange', look);
			return () => document.removeEventListener('visibilitychange', look);
		});
	}

	#reset(): void {
		this.#clockless = false;
		this.#finishing = false;
		this.#when = null;
		this.#next = null;
		this.#other = null;
		this.#forgetChoices();
		this.#lookedAt = now();
		this.#saved = false;
		clearTimeout(this.#savedTimer);
	}

	#forgetChoices(): void {
		this.#reps = null;
		this.#failureReps = null;
		this.#durationMs = null;
		this.#weightG = null;
		this.#pace = null;
	}

	#entries = $derived.by(() => {
		const { data } = this.#page();
		const ofPlan = data.plan?.entries ?? [];
		return log.view([data.entry, data.last, ...ofPlan, page.data.open ?? null]);
	});

	// Derived, so that new data of the same entry doesn't look like another one.
	#id = $derived.by(() => this.#page().id);

	get id(): string {
		return this.#id;
	}

	get ready(): boolean {
		return log.ready;
	}

	get entry(): EntryWithSets | null {
		return this.#entries.find(({ id }) => id === this.id) ?? null;
	}

	get #isFinished(): boolean {
		return this.entry !== null && this.entry.finishedAt !== null;
	}

	/** Null once it is out of the catalog; its entries stay. */
	get exercise(): LogPageData['exercise'] {
		return this.#page().data.exercise;
	}

	/** Of the exercise, from the entry when the catalog no longer has it. */
	get #facts() {
		const { exercise, entry } = this;
		if (exercise) return exercise;
		if (!entry) throw new Error('Neither an exercise nor an entry');
		const { exerciseId: id, exerciseName: name, logType, load } = entry;
		return { id, name, logType, load };
	}

	get name(): string {
		return this.#facts.name;
	}

	get logType(): LogType {
		return this.entry?.logType ?? this.#facts.logType;
	}

	get countsReps(): boolean {
		return countsReps(this.logType);
	}

	get hasWeight(): boolean {
		return hasWeight(this.logType) && this.weights.length > 0;
	}

	get load() {
		return this.entry?.load ?? this.#facts.load;
	}

	get weights() {
		return this.#page().data.weights;
	}

	get barCounted(): boolean {
		return this.#page().data.barCounted;
	}

	get #info() {
		return page.data.exercises?.[this.entry?.exerciseId ?? this.#facts.id];
	}

	/** Walks and mobility, whose sets take long. */
	get long(): boolean {
		return this.#info?.long ?? this.logType === 'walk';
	}

	get restMs(): number {
		return (this.#info?.restS ?? this.exercise?.restS ?? DEFAULT_REST_S) * 1000;
	}

	get state(): LogState {
		const review = this.#review?.id === this.id ? this.#review.value : this.#isFinished;
		const state = logState(this.entry, {
			review,
			long: this.long,
			lookedAt: this.#lookedAt,
			skippedId: restSkips.id
		});
		// Its drawer is open; behind it nothing should change.
		if (this.#finishing) return { kind: 'ready' };
		// Another exercise that runs ends this one after each set, which changes nothing here.
		if (state.kind === 'ended' && this.clockless) return { kind: 'ready' };
		// What isn't in the catalog can't be started again.
		return state.kind === 'ended' && !this.exercise ? { kind: 'review' } : state;
	}

	get #day(): string | null {
		return this.#page().day;
	}

	/** Sets are written after they were done, without times. */
	get clockless(): boolean {
		return this.#day !== null || this.#clockless;
	}
	set clockless(on: boolean) {
		this.#clockless = on;
		this.#forgetChoices();
	}

	/** On a past day there is nothing to time. */
	get canUseClock(): boolean {
		return this.#day === null;
	}

	/** After "Gata exercițiul", while the drawer asks how it was. */
	get finishing(): boolean {
		return this.#finishing;
	}

	/** Null for an exercise done outside the plan of today. */
	get plan(): LogPlan | null {
		return this.#day === null ? this.#page().data.plan : null;
	}

	/**
	 * From then on "Gata exercițiul" is what comes next, once this entry has a set to end: the
	 * plan has its sets, or it was a walk, which is one.
	 */
	get enough(): boolean {
		const sets = this.#sets;
		if (this.state.kind === 'running' || sets.length === 0) return false;
		return this.logType === 'walk' || planDone([...this.#earlier, ...sets], this.plan);
	}

	/** The sets that the item of the plan got today before the entry that Start goes on with. */
	get #earlier(): LogSet[] {
		const { plan } = this;
		if (!plan) return [];
		const ended = this.state.kind === 'ended';
		return this.#entries
			.filter(
				({ id, exerciseId, day }) =>
					(id !== this.id || ended) && exerciseId === plan.item.exerciseId && day === plan.day
			)
			.flatMap(({ sets }) => liveSets(sets))
			.filter(({ startedAt, stoppedAt }) => startedAt === null || stoppedAt !== null);
	}

	/** The number of the first set of this entry: the plan counts those done earlier today. */
	get firstNumber(): number {
		return this.state.kind === 'review' ? 1 : this.#earlier.length + 1;
	}

	/** Where the person goes once it is done: the plan, or the day of the entry. */
	get backTo(): string {
		if (this.plan && this.state.kind !== 'review') return '/plan';
		return dayHref(this.entry?.day ?? this.#day, page.data.tz!);
	}

	/** When it was done, for an entry written without the clock. */
	get when(): number {
		if (this.entry) return this.entry.startedAt;
		if (this.#when !== null) return this.#when;
		const tz = page.data.tz!;
		return this.#day === null ? this.#lookedAt : atTime(this.#day, timeOf(this.#lookedAt, tz), tz);
	}

	/** Clock times would contradict it. */
	get canSetWhen(): boolean {
		return this.entry?.sets.every((set) => set.startedAt === null) ?? true;
	}

	setWhen(ms: number): void {
		if (this.entry) log.writeEntry(this.id, { startedAt: ms });
		else this.#when = ms;
	}

	/** Kept over a reload, so that a page which saw the exercise end still offers Start. */
	get reviewSnapshot(): { id: string; value: boolean } | null {
		return this.#review;
	}
	set reviewSnapshot(kept: { id: string; value: boolean } | null) {
		if (kept?.id === this.id && !kept.value) this.#review = kept;
	}

	/** While the page of the next entry opens: since when its first set runs. */
	get startingSince(): number | null {
		return this.#opening ? (this.#next?.startedAt ?? null) : null;
	}

	/** The live sets of the entry that Start goes on with; none once it has ended. */
	get #sets(): LogSet[] {
		return this.state.kind === 'ended' ? [] : liveSets(this.entry?.sets ?? []);
	}

	/** The sets before the one that runs or comes next. */
	get #before(): LogSet[] {
		const { state } = this;
		const sets = this.#sets;
		const own =
			state.kind === 'running' || state.kind === 'stale'
				? sets.slice(0, sets.indexOf(state.set))
				: sets;
		return [...this.#earlier, ...own];
	}

	/** The times the exercise was done before this entry, those that are known here. */
	#timesBefore = $derived.by(() => {
		const { entry } = this;
		const before = entry?.startedAt ?? Infinity;
		return this.#entries.filter(
			(other) =>
				other.id !== this.id &&
				other.exerciseId === (entry?.exerciseId ?? this.#facts.id) &&
				other.barCounted === this.barCounted &&
				other.startedAt < before &&
				other.sets.some((set) => set.startedAt === null || set.stoppedAt !== null)
		);
	});

	/** The last time the exercise was done before this entry. */
	get last(): EntryWithSets | null {
		return this.state.kind === 'ended' ? this.entry : (this.#timesBefore.at(-1) ?? null);
	}

	/** The id of the set that was more than ever before. */
	get record(): string | null {
		return this.#record;
	}
	#record = $derived.by(() => {
		const { entry, logType } = this;
		// What was done without the laptop isn't in its answer.
		const local = bestOf(
			logType,
			this.#timesBefore.flatMap((other) => (other.logType === logType ? other.sets : []))
		);
		const unsure = this.#unconfirmedId;
		const sure = entry && { ...entry, sets: entry.sets.filter(({ id }) => id !== unsure) };
		return recordSet(sure, mergeBest(logType, this.#page().data.best, local));
	});

	/** The set just stopped, while its reps are only a guess: no record comes from that. */
	get #unconfirmedId(): string | null {
		const { entry } = this;
		const set = liveSets(entry?.sets ?? []).at(-1);
		if (!entry || !set || !this.countsReps || entry.finishedAt !== null) return null;
		const isGuess = set.startedAt !== null && set.stoppedAt !== null;
		return isGuess && set.id !== this.#confirmedId ? set.id : null;
	}

	get #lastSets(): LogSet[] {
		return this.last ? liveSets(this.last.sets) : [];
	}

	/** Of the set that runs or comes next. */
	get number(): number {
		return this.#before.length + 1;
	}

	/** The value of the reps wheel: of the set just finished, else what Stop will save. */
	get reps(): string {
		const { state } = this;
		if ('after' in state) return repsValue(state.after);
		const { suggestion } = this;
		return (
			this.#reps ??
			presetReps(this.#before, this.#lastSets, this.#targetLow, suggestion?.targetReps)
		);
	}

	get #targetLow(): number | null {
		return this.entry?.targetLow ?? this.plan?.item.targetLow ?? this.exercise?.targetLow ?? null;
	}

	/** How many there were in a set "to failure", if it was said. */
	get failureReps(): number | null {
		const { state } = this;
		return 'after' in state ? state.after.reps : this.#failureReps;
	}

	/** Of the next set without the clock. */
	get durationMs(): number {
		return (
			this.#durationMs ??
			this.#before.at(-1)?.durationMs ??
			this.#lastSets[this.#before.length]?.durationMs ??
			this.targetMs
		);
	}

	/** What a set should take, when it has to be guessed. */
	get targetMs(): number {
		return targetMsOf(this.logType, this.#targetLow);
	}

	get durationUnit(): 'minutes' | 'seconds' {
		return durationUnitOf(this.logType);
	}

	/** The weight of the running set, else of the next one; null without weights. */
	get weightG(): number | null {
		if (!this.hasWeight) return null;
		const { state } = this;
		const own =
			state.kind === 'running' || state.kind === 'stale' ? state.set.weightG : this.#weightG;
		return (
			own ??
			presetWeight(this.#before, this.#lastSets, this.weights, {
				planned: this.plan?.item.weightG,
				suggested: this.suggestion?.weightG ?? null
			})
		);
	}

	/**
	 * For the entry of the page: not for the one that Start begins after it, nor for a day
	 * gone by, nor where the plan has decided.
	 */
	get suggestion(): Suggestion | null {
		if (this.#day !== null || this.state.kind === 'ended') return null;
		if (this.plan && this.plan.item.weightG !== null) return null;
		return this.#page().data.suggestion;
	}

	/** Said before the first set only. */
	get coldStart(): Warning | null {
		const { exercise, state } = this;
		const waits = state.kind === 'ended' || (state.kind === 'ready' && this.#sets.length === 0);
		if (!exercise || !waits || this.clockless) return null;
		// The log of this device may know of a later set than the laptop.
		const ends = [...this.#entries, ...(log.open ? [log.open] : [])].flatMap(({ sets }) =>
			liveSets(sets).map(({ startedAt, stoppedAt, createdAt }) =>
				startedAt === null ? createdAt : (stoppedAt ?? log.now)
			)
		);
		const lastSetAt = Math.max(this.#page().data.lastSetAt ?? 0, ...ends);
		return coldStart(exercise, lastSetAt || null, log.now);
	}

	get pace(): Pace {
		const { state } = this;
		if ('after' in state && state.after.pace) return state.after.pace;
		return this.#pace ?? presetPace(this.#before, this.#lastSets);
	}

	/** True for a moment after a change was saved. */
	get saved(): boolean {
		return this.#saved;
	}

	#sayingSaved(): void {
		clearTimeout(this.#savedTimer);
		this.#saved = false;
		// Once, when the wheel has come to rest.
		this.#savedTimer = setTimeout(() => {
			this.#saved = true;
			this.#savedTimer = setTimeout(() => (this.#saved = false), SAVED_FOR_MS);
		}, SAVED_AFTER_MS);
	}

	setReps(value: string): void {
		const { state } = this;
		if (!('after' in state)) {
			this.#reps = value;
			this.#failureReps = null;
			return;
		}
		this.#confirmedId = state.after.id;
		log.writeSet(state.after.id, repsChanges(value));
		this.#sayingSaved();
	}

	/** After "to failure": how many there were, if it is said. */
	setFailureReps(reps: number | null): void {
		const { state } = this;
		if (!('after' in state)) {
			this.#failureReps = reps;
			return;
		}
		this.#confirmedId = state.after.id;
		log.writeSet(state.after.id, { reps });
		this.#sayingSaved();
	}

	setDuration(ms: number): void {
		this.#durationMs = ms;
	}

	setWeight(weightG: number): void {
		const { state } = this;
		if (state.kind === 'running') log.writeSet(state.set.id, { weightG });
		else this.#weightG = weightG;
	}

	setPace(pace: Pace): void {
		const { state } = this;
		if ('after' in state) {
			log.writeSet(state.after.id, { pace });
			this.#sayingSaved();
		} else {
			this.#pace = pace;
		}
	}

	#newEntry(id: string, startedAt: number, at: number, more: EntryChanges = {}): void {
		const { exercise, plan } = this;
		if (!exercise) return;
		const { sets, targetLow, targetHigh } = plan?.item ?? exercise;
		log.writeEntry(
			id,
			{
				exerciseId: exercise.id,
				exerciseName: exercise.name,
				logType: exercise.logType,
				load: exercise.load,
				barCounted: this.barCounted,
				planItemId: plan?.item.id ?? null,
				targetSets: sets,
				targetLow,
				targetHigh,
				startedAt,
				createdAt: at,
				...more
			},
			at
		);
	}

	#findOther(at: number): OtherSet | null {
		const { open } = log;
		if (!open || open.id === this.id) return null;
		const set = open.sets.find(({ startedAt, stoppedAt }) => startedAt !== null && !stoppedAt);
		if (!set) return null;
		const { logType } = open;
		const long = page.data.exercises?.[open.exerciseId]?.long ?? logType === 'walk';
		return {
			entry: open,
			set,
			stale: isStale(set, long, at),
			targetMs: targetMsOf(logType, open.targetLow),
			durationUnit: durationUnitOf(logType)
		};
	}

	/** Set while the page asks what to do with it. */
	get other(): OtherSet | null {
		return this.#other;
	}

	leaveOther(): void {
		this.#other = null;
	}

	/** Ends the set of the other exercise, whose entry `settle` then finishes, and starts here. */
	stopOther(answer?: StaleAnswer): void {
		// Before: the delete below offers an undo of its own.
		dismissUndos();
		this.#other = null;
		const at = now();
		// It may have been stopped on another device while the page asked.
		const other = this.#findOther(at);
		if (other) {
			const { set } = other;
			if (answer === 'delete') {
				log.remove('set', set.id, 'Setul e șters.');
			} else {
				const times = answer === undefined ? stopTimes(set, at) : staleTimes(set, answer, at);
				log.writeSet(set.id, { ...times, ...valuesOf(other) }, at);
			}
		}
		this.#start(at);
	}

	start(): void {
		dismissUndos();
		this.#start(now());
	}

	#start(at: number): void {
		if (!log.ready) return;
		unlockSound();
		const { state, entry, weightG } = this;
		const last = this.#lastSets;
		const suggested = this.suggestion?.targetReps ?? null;
		if (this.#next) {
			void this.#openNext();
			return;
		}
		if (['running', 'stale', 'review'].includes(state.kind)) return;
		this.#other = this.#findOther(at);
		if (this.#other) return;
		const id = state.kind === 'ended' ? crypto.randomUUID() : this.id;
		const startedAt = startTime(this.#entries, at);
		if (!entry || state.kind === 'ended') this.#newEntry(id, startedAt, at);
		else if (entry.sets.length === 0) log.writeEntry(id, { startedAt }, at);
		log.writeSet(
			crypto.randomUUID(),
			// The same: sets are ordered by when they were created.
			{ entryId: id, startedAt, createdAt: startedAt, ...(weightG === null ? {} : { weightG }) },
			at
		);
		begun = { id, last, suggested };
		this.#forgetChoices();
		if (state.kind === 'ended') {
			this.#next = { id, startedAt };
			void this.#openNext();
		}
	}

	/** The set runs already; only the address is behind. */
	async #openNext(): Promise<void> {
		if (!this.#next || this.#opening) return;
		this.#opening = true;
		await goto(logHref({ id: this.#next.id, exerciseId: this.#facts.id }), {
			replace: true,
			reset: false
		}).catch(() => {});
		this.#opening = false;
	}

	/** Saves the set at once, with what the wheels stand on. */
	stop(at = now()): void {
		const { state } = this;
		if (!log.ready || state.kind !== 'running') return;
		// Again, for a page opened while the set ran.
		unlockSound();
		log.writeSet(state.set.id, { ...stopTimes(state.set, at), ...this.#values() }, at);
		this.#forgetChoices();
	}

	/** What the wheels stand on, by the type of the exercise. */
	#values(): SetChanges {
		const { weightG, failureReps } = this;
		const reps = repsChanges(this.reps);
		return {
			...(weightG === null ? {} : { weightG }),
			...(this.countsReps ? { ...reps, reps: reps.toFailure ? failureReps : reps.reps } : {}),
			...(this.logType === 'walk' ? { pace: this.pace } : {})
		};
	}

	/** Each call adds a set with the same values to this entry, whatever else is going on. */
	saveUnclocked(): void {
		if (!log.ready) return;
		const at = now();
		const { entry, id } = this;
		const number = this.firstNumber + (entry?.sets.length ?? 0);
		if (!entry) {
			const startedAt = this.#day === null ? (this.#when ?? at) : this.when;
			// What is written for a past day isn't going on now.
			this.#newEntry(id, startedAt, at, this.#day === null ? {} : { finishedAt: startedAt });
		}
		const setId = crypto.randomUUID();
		log.writeSet(
			setId,
			{
				entryId: id,
				createdAt: startTime(this.#entries, at),
				...this.#values(),
				...(this.countsReps ? {} : { durationMs: this.durationMs })
			},
			at
		);
		if (this.#savedToast) dismissToast(this.#savedToast);
		this.#savedToast = showUndo({
			message: `Setul ${number} salvat`,
			onundo: () => {
				const undoneAt = now();
				log.writeSet(setId, { deletedAt: undoneAt }, undoneAt);
			},
			onexpire: () => {}
		});
	}

	/** A correction; the stop of a set with the clock follows its duration. */
	editSet(id: string, { durationMs, ...changes }: Omit<SetChanges, 'stoppedAt'>): void {
		const set = this.entry?.sets.find((other) => other.id === id);
		if (!set || !log.ready) return;
		const at = now();
		const times = durationMs == null ? {} : correctDuration(set, durationMs, at);
		if ('reps' in changes) this.#confirmedId = id;
		log.writeSet(id, { ...changes, ...times }, at);
	}

	removeSet(id: string): void {
		log.remove('set', id, 'Setul e șters.');
	}

	editEntry(changes: Pick<EntryChanges, 'feel' | 'note'>): void {
		if (log.ready && this.entry) log.writeEntry(this.id, changes);
	}

	removeEntry(): void {
		if (!log.ready || !this.entry) return;
		// Once it is hidden, its day isn't known any more.
		const { backTo } = this;
		log.remove('entry', this.id, 'Exercițiul e șters.');
		void goto(backTo);
	}

	/** About a set that was left running: how long it took, or what to do with it. */
	answerStale(answer: StaleAnswer): void {
		const { state } = this;
		if (!log.ready || state.kind !== 'stale') return;
		const { id } = state.set;
		if (answer === 'delete') {
			this.removeSet(id);
			return;
		}
		const at = now();
		log.writeSet(id, { ...staleTimes(state.set, answer, at), ...this.#values() }, at);
	}

	skipRest(): void {
		const { state } = this;
		if (state.kind === 'resting') restSkips.id = state.after.id;
	}

	discard(): void {
		const { state } = this;
		if (!log.ready || state.kind !== 'running') return;
		this.#weightG = state.set.weightG;
		log.remove('set', state.set.id, 'Am renunțat la set.');
	}

	/** Over at once; what the drawer then asks can wait, or stay without an answer. */
	finish(): void {
		if (!log.ready || !this.entry) return;
		const at = now();
		this.stop(at);
		const times = this.entry.sets.flatMap(({ startedAt, stoppedAt }) => [
			stoppedAt ?? 0,
			startedAt === null ? 0 : startedAt + 1
		]);
		// Never before its own sets, else it would open again.
		log.writeEntry(this.id, { finishedAt: Math.max(at, ...times) }, at);
		this.#finishing = true;
	}
}
