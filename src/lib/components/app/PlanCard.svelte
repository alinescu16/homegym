<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Session } from '#lib/client/session.svelte.js';
	import Menu from '#lib/components/ui/Menu.svelte';
	import ModelCredit from './ModelCredit.svelte';
	import PlanItemRow from './plan/PlanItemRow.svelte';

	/** `credit`: nothing else on the page names whose model the pictures show. */
	let { session, credit }: { session: Session; credit: boolean } = $props();

	const SHOWN = 6;

	const items = $derived(session.items);
	const total = $derived(items.length);
	const left = $derived(items.filter(({ done }) => !done));
	const shown = $derived(total <= SHOWN ? items : (left.length ? left : items).slice(0, SHOWN));
</script>

<div class="flex flex-col gap-2">
	<!-- Each exercise goes by a swipe; the whole of it only from the menu. -->
	<div class="rounded-lg border bg-card">
		<div class="flex items-center pr-1 select-none">
			<a
				href="/plan"
				class="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-4 -outline-offset-2 active:bg-muted"
			>
				<span class="flex min-w-0 flex-1 flex-col">
					<span class="font-medium">Sesiunea de azi</span>
					<span class="text-sm text-muted-foreground">
						{total - left.length} din {total}
						{total === 1 ? 'făcut' : 'făcute'}
					</span>
				</span>
				<span>{left.length === 0 ? 'Vezi planul' : session.begun ? 'Continuă' : 'Începe'}</span>
				<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
			</a>
			<Menu
				label="Mai multe despre sesiune"
				items={[{ value: 'clear', label: 'Șterge sesiunea' }]}
				onselect={() => session.clear()}
			/>
		</div>
		<ul aria-label="Exercițiile sesiunii" class="divide-y border-t px-4">
			{#each shown as item (item.id)}
				<PlanItemRow {session} {item} index={0} surface="bg-card" />
			{/each}
		</ul>
		{#if shown.length < total}
			<a
				href="/plan"
				class="flex min-h-12 items-center justify-center rounded-b-lg border-t font-medium -outline-offset-2 active:bg-muted"
			>
				Vezi toate ({total})
			</a>
		{/if}
	</div>
	{#if credit && shown.some(({ exercise }) => exercise.image)}
		<p class="text-xs text-muted-foreground"><ModelCredit /></p>
	{/if}
</div>
