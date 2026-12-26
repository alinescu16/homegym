<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { now } from '#lib/client/clock.js';
	import { dayHref, startExercise } from '#lib/client/start.js';
	import ExerciseList from '#lib/components/app/ExerciseList.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { dayOf } from '#lib/domain/day.js';
	import type { ExerciseSummary } from '#lib/domain/exercise.js';
	import { DEFAULT_FILTERS } from '#lib/domain/exercise-filters.js';
	import { formatDate } from '#lib/domain/format.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let filters = $state.raw(DEFAULT_FILTERS);
	/** Today needs no day, and tomorrow can't be written. */
	const pastDay = $derived(data.day && data.day < dayOf(now(), data.tz) ? data.day : null);

	let backInHistory = $state(false);
	afterNavigate(({ from, type }) => {
		backInHistory = from !== null && type !== 'popstate';
	});
</script>

<svelte:head>
	<title>Alege un exercițiu · HomeGym</title>
</svelte:head>

<SubpageHeader title="Alege un exercițiu" back={dayHref(pastDay, data.tz)} {backInHistory} />
{#if pastDay}
	<p class="text-muted-foreground">Pentru {formatDate(pastDay)}</p>
{/if}
<ExerciseList
	exercises={data.library}
	recent={data.recent}
	week={data.week}
	mode="pick"
	bind:filters
	onpick={({ id }: ExerciseSummary) => void startExercise(id, pastDay ?? undefined)}
/>
