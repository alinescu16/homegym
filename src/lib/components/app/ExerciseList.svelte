<script lang="ts">
	import { onMount } from 'svelte';
	import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
	import Check from '@lucide/svelte/icons/check';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import Rows from '@lucide/svelte/icons/rows-3';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import X from '@lucide/svelte/icons/x';
	import { pushCards } from '#lib/client/card-swipe.js';
	import { Editable } from '#lib/client/editable.svelte.js';
	import { log } from '#lib/client/log.svelte.js';
	import { listView, type PerRow } from '#lib/client/list-view.svelte.js';
	import { page } from '$app/state';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import SearchField from '#lib/components/ui/SearchField.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import { showUndo } from '#lib/components/ui/toasts.js';
	import Select from '#lib/components/ui/Select.svelte';
	import { dayOf } from '#lib/domain/day.js';
	import { EQUIPMENT_LABELS, missingText } from '#lib/domain/equipment.js';
	import { LEVEL_LABELS, MUSCLE_LABELS, type ExerciseSummary } from '#lib/domain/exercise.js';
	import {
		DEFAULT_FILTERS,
		filterExercises,
		filtersToQuery,
		type ExerciseFilters
	} from '#lib/domain/exercise-filters.js';
	import {
		EXERCISE_ORDERS,
		groupExercises,
		ORDER_LABELS,
		type ExerciseOrder
	} from '#lib/domain/exercise-order.js';
	import { countText } from '#lib/domain/format.js';
	import type { EntryWithSets } from '#lib/domain/log.js';
	import { doneText, doneThisWeek } from '#lib/domain/week-done.js';
	import CardMedia from './CardMedia.svelte';
	import DoneTip from './DoneTip.svelte';
	import ExerciseFilterDrawer from './ExerciseFilterDrawer.svelte';
	import ModelCredit from './ModelCredit.svelte';

	type Props = {
		exercises: ExerciseSummary[];
		filters: ExerciseFilters;
		/** Ids, the last done first: the first few that can be done are shown until something is searched. */
		recent?: string[];
		/** The entries of this week: what was done has a mark. */
		week?: EntryWithSets[];
		/** The order in the address; without one, that of this device. */
		order?: ExerciseOrder | null;
		onorder?: (order: ExerciseOrder) => void;
	} & (
		| { mode: 'link'; onpick?: never; selected?: never }
		| { mode: 'pick'; onpick: (exercise: ExerciseSummary) => void; selected?: never }
		| { mode: 'multi'; selected: string[]; onpick?: never }
	);

	let {
		exercises: stored,
		filters = $bindable(),
		recent = [],
		week = [],
		order = null,
		onorder,
		mode,
		onpick,
		selected = $bindable()
	}: Props = $props();

	// The top margin keeps a focused card clear of the search field.
	const CARD =
		'card flex w-full flex-1 min-h-14 scroll-mt-20 flex-col overflow-hidden rounded-lg border bg-card text-left hover:bg-muted/50 active:bg-muted aria-pressed:border-foreground aria-pressed:bg-secondary aria-pressed:ring-1 aria-pressed:ring-foreground';

	/** A long press is ours, not one that selects text or opens a menu. */
	const HOLDABLE = 'select-none [-webkit-touch-callout:none]';

	const PER_ROW = [
		{ value: 'more', label: '2 pe rând', icon: LayoutGrid },
		{ value: 'one', label: '1 pe rând', icon: Rows }
	];

	onMount(() => listView.read());

	const ORDER_OPTIONS = EXERCISE_ORDERS.map((value) => ({ value, label: ORDER_LABELS[value] }));

	const RECENT_SHOWN = 6;
	const id = $props.id();

	const library = new Editable(() => stored);
	const exercises = $derived(library.current);
	const hiddenCount = $derived(exercises.filter(({ hidden }) => hidden).length);
	let pushed = $state.raw<{ id: string; isReady: boolean } | null>(null);

	/** What the push uncovers: it hides, and among the hidden ones it shows again. */
	const PushIcon = $derived(filters.hiddenOnly ? Eye : EyeOff);

	let drawerOpen = $state(false);
	let results = $state<HTMLElement>();

	const found = $derived(filterExercises(exercises, filters));
	const isSearch = $derived(filters.q.trim() !== '');
	const sorted = $derived(order ?? listView.order);
	const today = $derived(dayOf(log.now, page.data.tz!));
	const done = $derived(doneThisWeek(log.view([...week, page.data.open ?? null]), today));
	const active = $derived(activeFilters(filters));
	const recentOnes = $derived(
		filtersToQuery(filters)
			? []
			: recent
					.flatMap((id) => found.find((exercise) => exercise.id === id) ?? [])
					.slice(0, RECENT_SHOWN)
	);
	const groups = $derived(groupExercises(found, sorted, { muscle: filters.muscle, isSearch }));
	/** One list without headings, after others that have one. */
	const restTitle = $derived(recentOnes.length ? 'Toate' : null);
	const withMissing = $derived(
		found.length === 0 && filters.doableOnly
			? filterExercises(exercises, { ...filters, doableOnly: false }).length
			: 0
	);

	const hiddenOnes = $derived(
		found.length === 0 && filters.q.trim() && !filters.hiddenOnly
			? filterExercises(exercises, { ...filters, hiddenOnly: true }).length
			: 0
	);

	/** What can be taken off one by one, each with the change that does it. */
	function activeFilters({ muscle, gear, level, doableOnly, hiddenOnly }: ExerciseFilters) {
		const list: { label: string; off: Partial<ExerciseFilters> }[] = [];
		if (muscle) list.push({ label: MUSCLE_LABELS[muscle], off: { muscle: null } });
		if (gear) {
			const label = gear === 'none' ? 'Fără echipament' : EQUIPMENT_LABELS[gear];
			list.push({ label, off: { gear: null } });
		}
		if (level) list.push({ label: LEVEL_LABELS[level], off: { level: null } });
		if (!doableOnly) list.push({ label: 'Și ce nu pot face', off: { doableOnly: true } });
		if (hiddenOnly) list.push({ label: 'Ascunse', off: { hiddenOnly: false } });
		return list;
	}

	function change(part: Partial<ExerciseFilters>) {
		filters = { ...filters, ...part };
		toStart();
	}

	function sort(next: ExerciseOrder) {
		listView.order = next;
		onorder?.(next);
		toStart();
	}

	/** New results are read from their start, not from where the old ones were left. */
	function toStart() {
		if (results && results.getBoundingClientRect().top < 0)
			results.scrollIntoView({ block: 'start' });
	}

	/** For the buttons that vanish once pressed: the focus needs another place. */
	function changeAndFocus(part: Partial<ExerciseFilters>) {
		change(part);
		results?.focus({ preventScroll: true });
	}

	function setHidden(id: string, hidden: boolean) {
		const next = library.current.map((one) => (one.id === id ? { ...one, hidden } : one));
		void library.change(next, 'PATCH', `/api/exercises/${id}/prefs`, { hidden });
	}

	/** The other way round among the hidden ones. */
	function flip(id: string) {
		const hidden = !filters.hiddenOnly;
		setHidden(id, hidden);
		results?.focus({ preventScroll: true });
		showUndo({
			message: hidden ? 'Exercițiul e ascuns.' : 'Exercițiul apare din nou.',
			onundo: () => setHidden(id, !hidden),
			onexpire: () => {}
		});
	}

	const push = (list: HTMLElement) =>
		pushCards(list, { onswipe: (swiped) => (pushed = swiped), onpushed: flip });

	function tipOf({ id }: ExerciseSummary) {
		const days = done.get(id);
		return days && doneText(days, today);
	}

	const isSelected = (id: string) => selected?.includes(id) ?? false;

	function toggle(id: string) {
		const others = selected?.filter((other) => other !== id) ?? [];
		selected = isSelected(id) ? others : [...others, id];
	}
</script>

<div data-wide>
	<div
		class="sticky top-(--open-top) z-1 -mx-4 flex gap-2 bg-background px-4 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2"
	>
		<div class="min-w-0 flex-1">
			<SearchField
				label="Caută exerciții"
				placeholder="Nume sau mușchi…"
				bind:value={() => filters.q, (q: string) => change({ q })}
			/>
		</div>
		<Button
			variant="outline"
			size="icon"
			class="relative"
			aria-label={active.length
				? `Filtre, ${active.length} ${active.length === 1 ? 'activ' : 'active'}`
				: 'Filtre'}
			onclick={() => (drawerOpen = true)}
		>
			<SlidersHorizontal aria-hidden="true" />
			{#if active.length}
				<span
					aria-hidden="true"
					class="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background"
				>
					{active.length}
				</span>
			{/if}
		</Button>
	</div>

	<div
		bind:this={results}
		{@attach push}
		tabindex="-1"
		role="group"
		aria-label="Rezultate"
		class="scroll-mt-[calc(env(safe-area-inset-top)+3.75rem)] outline-none"
	>
		<div class="flex items-center justify-between gap-3 pt-1 pb-2">
			<p role="status" class="text-sm text-muted-foreground">
				{countText(found.length, 'exercițiu', 'exerciții')}
			</p>
			<div class="flex shrink-0 items-center gap-2">
				<Select
					label="Sortează după"
					icon={ArrowUpDown}
					options={ORDER_OPTIONS}
					value={sorted}
					onchange={(value: string) => sort(value as ExerciseOrder)}
				/>
				<SegmentedControl
					label="Exerciții pe rând"
					labelHidden
					options={PER_ROW}
					value={listView.perRow}
					onchange={(value: string) => (listView.perRow = value as PerRow)}
				/>
			</div>
		</div>

		{#if active.length}
			<ul aria-label="Filtre active" class="flex flex-wrap gap-x-2 pb-2">
				{#each active as { label, off } (label)}
					<li>
						<button
							type="button"
							class="flex h-11 items-center rounded-full -outline-offset-2"
							aria-label={`Scoate filtrul ${label}`}
							onclick={() => changeAndFocus(off)}
						>
							<Badge variant="secondary" class="h-8 gap-1.5 pr-2 pl-3 text-sm">
								{label}
								<X class="text-muted-foreground" aria-hidden="true" />
							</Badge>
						</button>
					</li>
				{/each}
			</ul>
		{/if}

		{#if withMissing || hiddenOnes}
			<Empty.Root>
				<Empty.Header>
					<Empty.Title>
						{withMissing
							? 'Îți lipsește echipamentul pentru ce cauți.'
							: 'Ce cauți este printre cele ascunse.'}
					</Empty.Title>
				</Empty.Header>
				<Empty.Content>
					{#if withMissing}
						<Button variant="secondary" onclick={() => changeAndFocus({ doableOnly: false })}>
							Arată și ce nu pot face ({withMissing})
						</Button>
					{/if}
					{#if hiddenOnes}
						<Button variant="secondary" onclick={() => changeAndFocus({ hiddenOnly: true })}>
							Arată și ascunse ({hiddenOnes})
						</Button>
					{/if}
				</Empty.Content>
			</Empty.Root>
		{:else if found.length === 0}
			<Empty.Root>
				<Empty.Header>
					<Empty.Title>
						{filters.hiddenOnly && !hiddenCount
							? 'Niciun exercițiu ascuns.'
							: 'Niciun exercițiu găsit'}
					</Empty.Title>
				</Empty.Header>
				{#if filtersToQuery(filters)}
					<Empty.Content>
						<Button variant="secondary" onclick={() => changeAndFocus(DEFAULT_FILTERS)}>
							{active.length ? 'Șterge filtrele' : 'Șterge căutarea'}
						</Button>
					</Empty.Content>
				{/if}
			</Empty.Root>
		{:else}
			<div class="flex flex-col gap-6">
				{#if recentOnes.length}
					<section aria-labelledby="{id}-recent">
						<h2 id="{id}-recent" class="font-semibold">Recente</h2>
						{@render list(recentOnes)}
					</section>
				{/if}
				{#each groups as { key, label, exercises } (key)}
					<section>
						{#if label ?? restTitle}<h2 class="font-semibold">{label ?? restTitle}</h2>{/if}
						{@render list(exercises)}
					</section>
				{/each}
			</div>
		{/if}
		{#if hiddenCount && !filters.hiddenOnly && !hiddenOnes}
			<Button
				variant="ghost"
				class="mt-4 -ml-4 text-muted-foreground"
				onclick={() => changeAndFocus({ ...DEFAULT_FILTERS, hiddenOnly: true })}
			>
				<EyeOff aria-hidden="true" />
				{hiddenCount === 1
					? 'Un exercițiu ascuns'
					: `${countText(hiddenCount, 'exercițiu', 'exerciții')} ascunse`}
			</Button>
		{/if}
		{#if found.some(({ image }) => image)}
			<p class="pt-4 text-xs text-muted-foreground"><ModelCredit /></p>
		{/if}
	</div>
</div>

{#if results}<DoneTip root={results} />{/if}

<ExerciseFilterDrawer
	bind:open={drawerOpen}
	{exercises}
	{filters}
	count={found.length}
	{hiddenCount}
	onchange={change}
/>

{#snippet list(exercises: ExerciseSummary[])}
	<ul class="mt-2 grid max-w-(--list-width) grid-cols-[repeat(var(--per-row),minmax(0,1fr))] gap-3">
		{#each exercises.map( (exercise) => ({ exercise, tip: tipOf(exercise) }) ) as { exercise, tip } (exercise.id)}
			<li
				data-push={isSelected(exercise.id) ? undefined : exercise.id}
				class={[
					'relative isolate flex flex-col',
					pushed?.id === exercise.id && 'overflow-hidden rounded-lg'
				]}
			>
				{#if mode === 'link'}
					<a
						href={`/exercitii/${exercise.id}`}
						class={[CARD, tip && HOLDABLE]}
						data-tip={tip}
						draggable={tip ? 'false' : undefined}
					>
						{@render card(exercise, tip)}
					</a>
				{:else if mode === 'pick'}
					<button
						type="button"
						class={[CARD, tip && HOLDABLE]}
						data-tip={tip}
						onclick={() => onpick?.(exercise)}
					>
						{@render card(exercise, tip)}
					</button>
				{:else}
					<button
						type="button"
						class={[CARD, tip && HOLDABLE]}
						data-tip={tip}
						aria-pressed={isSelected(exercise.id)}
						onclick={() => toggle(exercise.id)}
					>
						{@render card(exercise, tip)}
					</button>
				{/if}
				{#if filters.hiddenOnly}
					<Button variant="ghost" class="mt-1 w-full px-2" onclick={() => flip(exercise.id)}>
						<Eye aria-hidden="true" /> Arată din nou
						<span class="sr-only" lang="en">{exercise.name}</span>
					</Button>
				{/if}
				{#if pushed?.id === exercise.id}
					<div
						aria-hidden="true"
						class="absolute inset-0 -z-1 flex items-center rounded-lg bg-secondary px-4"
					>
						<PushIcon
							data-ready={pushed.isReady || undefined}
							class={['size-6 transition-transform duration-150', pushed.isReady && 'scale-140']}
						/>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet mark(place: string)}
	<span
		data-tip-anchor
		class={[
			'flex size-6 shrink-0 items-center justify-center rounded-full bg-day-full text-foreground ring-2 ring-card',
			place
		]}
	>
		<Check class="size-4" strokeWidth={3} aria-hidden="true" />
	</span>
{/snippet}

{#snippet card(
	{ id, name, mainMuscles, missing, hidden, image, video }: ExerciseSummary,
	tip: string | undefined
)}
	{#if image}
		<span class="picture relative block w-full shrink-0">
			<CardMedia {image} {video} />
			{#if tip}{@render mark('absolute top-2 right-2')}{/if}
		</span>
	{/if}
	<span class="flex w-full flex-1 flex-col items-start gap-1 p-3">
		<span class="flex w-full items-start justify-between gap-2">
			<span lang="en" class="min-w-0 leading-5 font-medium wrap-break-word">{name}</span>
			{#if tip && !image}{@render mark('-my-0.5')}{/if}
		</span>
		<span class="flex w-full flex-1 items-start justify-between gap-2">
			<span class="min-w-0 text-sm text-muted-foreground">
				{mainMuscles.map((muscle) => MUSCLE_LABELS[muscle]).join(', ')}
			</span>
			{#if mode === 'multi'}
				<span
					class={[
						'flex size-6 shrink-0 items-center justify-center self-end rounded-full border border-input',
						isSelected(id) && 'border-foreground bg-foreground text-background'
					]}
				>
					{#if isSelected(id)}<Check class="size-4" aria-hidden="true" />{/if}
				</span>
			{/if}
		</span>
		{#if tip}<span class="sr-only">{tip}</span>{/if}
		{#if missing.length || hidden}
			<span class="mt-1 flex max-w-full flex-wrap gap-1">
				{#if hidden}<Badge variant="secondary">Ascuns</Badge>{/if}
				{#if missing.length}
					<Badge variant="outline" class="h-auto max-w-full shrink rounded-lg whitespace-normal">
						{missingText(missing)}
					</Badge>
				{/if}
			</span>
		{/if}
	</span>
{/snippet}

<style>
	/* One on a row on a tablet: a picture as wide as the card would fill the screen. */
	@media (min-width: 768px) {
		:global(:root[data-per-row='one']) .card {
			flex-direction: row;
		}
		:global(:root[data-per-row='one']) .picture {
			width: 14rem;
		}
	}
</style>
