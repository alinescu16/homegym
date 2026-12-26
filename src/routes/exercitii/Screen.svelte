<script lang="ts">
	import { getScreen } from '#lib/client/screen.svelte.js';
	import { afterNavigate, goto } from '$app/navigation';
	import ExerciseList from '#lib/components/app/ExerciseList.svelte';
	import { filtersFromParams, type ExerciseFilters } from '#lib/domain/exercise-filters.js';
	import { listQuery, toOrder, type ExerciseOrder } from '#lib/domain/exercise-order.js';
	import { listView } from '#lib/client/list-view.svelte.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const screen = getScreen();

	// The page's own copy: the address follows a little later than the typing.
	let filters = $state.raw(filtersFromParams(screen.url.searchParams));
	/** Null while the address says nothing: then it is that of this device. */
	let order = $state<ExerciseOrder | null>(toOrder(screen.url.searchParams.get('sortare')));
	let query = screen.url.search;

	afterNavigate(({ type, from, to }) => {
		// By its own changes, or on another screen.
		if (type === 'goto' && from?.url.pathname === to?.url.pathname) return;
		if (!screen.isShown) return;
		filters = filtersFromParams(screen.url.searchParams);
		order = toOrder(screen.url.searchParams.get('sortare'));
		query = screen.url.search;
	});

	function change(next: ExerciseFilters) {
		filters = next;
		write();
	}

	function sort(next: ExerciseOrder) {
		order = next;
		write();
	}

	function write() {
		const next = listQuery(filters, order ?? listView.order);
		if (next === query) return;
		query = next;
		void goto(`/exercitii${query}`, { replace: true, reset: false });
	}
</script>

<svelte:head>
	{#if screen.isShown}<title>Exerciții · HomeGym</title>{/if}
</svelte:head>

<h1 class="text-xl font-semibold">Exerciții</h1>
<ExerciseList
	exercises={data.library}
	recent={data.recent}
	week={data.week}
	{order}
	onorder={sort}
	mode="link"
	bind:filters={() => filters, change}
/>
