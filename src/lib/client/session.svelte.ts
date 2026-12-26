import { browser } from '$app/env';
import { onDestroy } from 'svelte';
import { dismissToast, showUndo } from '#lib/components/ui/toasts.js';
import type { ExerciseSummary } from '#lib/domain/exercise.js';
import type { EntryWithSets } from '#lib/domain/log.js';
import { planItemText } from '#lib/domain/log-text.js';
import {
	isBegun,
	itemProgress,
	itemToContinue,
	itemUnderWay,
	moveItem,
	type Plan,
	type PlanInput,
	type PlanItem
} from '#lib/domain/plan.js';
import { planItems, type CheckedItem } from '#lib/domain/plan-check.js';
import type { BuildableWeight, Load } from '#lib/domain/plates.js';
import { PlanEditor } from './plan.svelte.js';
import { refresh } from './sync.js';

/** What a page has read of the session of today; at least what the exercises of its plan need. */
export type SessionData = {
	plan: Plan | null;
	today: string;
	library: ExerciseSummary[];
	weights: Partial<Record<Load, BuildableWeight[]>>;
	barCounted: Record<Load, boolean>;
};

/** Of the page on screen, which an undo changes. */
let shown: Session | null = null;
/** The last one, for an undo on a screen without a session: nothing there changes the plan. */
let latest: Session | null = null;
/** The toasts that can still put something back. */
let undos: string[] = [];

/** After each navigation: only the screens of the tabs keep what can still be put back. */
export function keepUndos(isTab: boolean): void {
	if (shown || isTab) return;
	undos.forEach(dismissToast);
	undos = [];
}

/** The page may have gone before its undo is pressed, or be one that isn't ready yet. */
async function putBackIn(edit: (items: PlanItem[]) => PlanItem[]): Promise<void> {
	if (shown) return void shown.change(edit);
	if (await latest?.change(edit)) await refresh();
}

const LOGGED_STAYS = 'Seturile făcute rămân.';

/**
 * The session of today on a page that shows its exercises: how far it is, and all that changes it.
 * Create it in a component. `entries` are those of today.
 */
export class Session {
	readonly editor: PlanEditor;
	#data: () => SessionData;
	#entries: () => EntryWithSets[];
	/** Also what older data had: an exercise just taken back may not be in the new one yet. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- `library` is what is followed
	#known = new Map<string, ExerciseSummary>();

	openedId = $state<string | null>(null);
	isDrawerOpen = $state(false);

	constructor(data: () => SessionData, entries: () => EntryWithSets[]) {
		this.#data = data;
		this.#entries = entries;
		this.editor = new PlanEditor(data);
		// eslint-disable-next-line @typescript-eslint/no-this-alias -- the page on screen
		if (browser) shown = latest = this;
		onDestroy(() => {
			if (shown === this) shown = null;
		});
	}

	readonly library = $derived.by((): ReadonlyMap<string, ExerciseSummary> => {
		for (const exercise of this.#data().library) this.#known.set(exercise.id, exercise);
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- made anew each time
		return new Map(this.#known);
	});
	readonly plan: Plan | PlanInput = $derived.by(() => this.editor.plan);
	readonly items: CheckedItem[] = $derived.by(() =>
		planItems(this.plan.items, this.library, this.#entries())
	);
	readonly next = $derived.by(() => itemToContinue(this.plan.items, this.#entries()));
	readonly underWay = $derived.by(() => itemUnderWay(this.plan.items, this.#entries()));
	readonly begun = $derived.by(() => isBegun(this.plan.items, this.#entries()));
	readonly opened = $derived.by(() => this.items.find(({ id }) => id === this.openedId));

	text(item: CheckedItem): string {
		return planItemText(item, item.exercise, this.barCounted(item));
	}
	weights({ exercise }: CheckedItem): BuildableWeight[] {
		return this.#data().weights[exercise.load] ?? [];
	}
	barCounted({ exercise }: CheckedItem): boolean {
		return this.#data().barCounted[exercise.load];
	}

	open(id: string): void {
		this.openedId = id;
		this.isDrawerOpen = true;
	}

	change(edit: (items: PlanItem[]) => PlanItem[]): Promise<boolean> {
		return this.editor.change((plan) => ({ ...plan, items: edit(plan.items) }));
	}

	move(id: string, by: number): void {
		void this.change((items) => moveItem(items, id, by));
	}

	/** Takes one out, with an undo. What was logged isn't of the plan, and stays. */
	remove(id: string): void {
		const index = this.plan.items.findIndex((item) => item.id === id);
		const item = this.plan.items[index];
		if (!item) return;
		this.isDrawerOpen = false;
		const message = `Am scos ${this.library.get(item.exerciseId)?.name}.`;
		this.#takeOut([item], message, (items) => items.toSpliced(index, 0, item));
	}

	/** Takes all of them out: without exercises there is no session. */
	clear(): void {
		const all = this.plan.items;
		if (all.length === 0) return;
		this.isDrawerOpen = false;
		this.#takeOut(all, 'Am șters sesiunea.', (items) => [
			...all.filter(({ exerciseId }) => items.every((other) => other.exerciseId !== exerciseId)),
			...items
		]);
	}

	#takeOut(gone: PlanItem[], message: string, putBack: (items: PlanItem[]) => PlanItem[]): void {
		const isLogged = gone.some((item) => itemProgress(item, this.#entries()).logged > 0);
		void this.change((items) => items.filter(({ id }) => gone.every((item) => item.id !== id)));
		undos.push(
			showUndo({
				message: isLogged ? `${message} ${LOGGED_STAYS}` : message,
				onundo: () =>
					void putBackIn((items) =>
						gone.every((item) => items.some(({ exerciseId }) => exerciseId === item.exerciseId))
							? items
							: putBack(items)
					),
				onexpire: () => {}
			})
		);
	}
}
