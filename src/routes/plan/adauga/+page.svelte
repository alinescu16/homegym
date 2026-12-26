<script lang="ts">
	import { goto } from '$app/navigation';
	import { PlanEditor } from '#lib/client/plan.svelte.js';
	import ExerciseList from '#lib/components/app/ExerciseList.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { DEFAULT_FILTERS } from '#lib/domain/exercise-filters.js';
	import { countText } from '#lib/domain/format.js';
	import type { ExerciseSummary } from '#lib/domain/exercise.js';
	import { newItem } from '#lib/domain/plan.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const editor = new PlanEditor(() => data);

	let filters = $state.raw(DEFAULT_FILTERS);
	let selected = $state.raw<string[]>([]);
	let adding = $state(false);

	const inPlan = $derived(new Set(editor.plan.items.map(({ exerciseId }) => exerciseId)));
	const library = $derived(data.library.filter(({ id }) => !inPlan.has(id)));
	/** Without what another page has put in the plan since. */
	const chosen = $derived(
		selected.flatMap((id) => library.find((exercise) => exercise.id === id) ?? [])
	);
	const itemFor = (exercise: ExerciseSummary) =>
		newItem(crypto.randomUUID(), exercise, data.suggested[exercise.id] ?? null);

	/** Stays as it was pressed while the plan is on its way and already holds the items. */
	let label = $state('');
	const text = $derived(
		adding
			? label
			: `Adaugă ${chosen.length === 1 ? 'un exercițiu' : countText(chosen.length, 'exercițiu', 'exerciții')}`
	);

	async function add() {
		if (adding) return;
		label = text;
		const items = chosen.map(itemFor);
		adding = true;
		const stored = await editor.change((plan) => ({ ...plan, items: [...plan.items, ...items] }));
		if (stored) await goto('/plan', { replace: true });
		adding = false;
	}
</script>

<svelte:head>
	<title>Adaugă exerciții · HomeGym</title>
</svelte:head>

<SubpageHeader title="Adaugă exerciții" back="/plan" />
<ExerciseList exercises={library} week={data.week} mode="multi" bind:filters bind:selected />

{#if adding || chosen.length}
	<div
		data-shell="start"
		class="fixed right-0 bottom-(--start-bottom) left-(--tabs-width) z-1 flex h-(--start-height) items-center bg-background pr-[calc(env(safe-area-inset-right)+1rem)] pl-[calc(env(safe-area-inset-left)+1rem)]"
	>
		<Button size="lg" class="mx-auto w-full max-w-lg" onclick={() => void add()}>{text}</Button>
	</div>
{/if}
