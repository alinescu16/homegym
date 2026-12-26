<script lang="ts">
	import { goto } from '$app/navigation';
	import type { Logging } from '#lib/client/logging.svelte.js';
	import { startItem } from '#lib/client/start.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import EntryNotes from './EntryNotes.svelte';

	type Props = { logging: Logging };

	let { logging }: Props = $props();

	/** The exercise is over already, so every way out leads to the day, or to the plan. */
	const leave = () => void goto(logging.backTo);
	const next = $derived(logging.plan?.next);
</script>

<Drawer
	bind:open={() => logging.finishing, (open: boolean) => !open && leave()}
	title="Cum a fost?"
	description="Dacă vrei; exercițiul e deja salvat."
>
	<EntryNotes {logging} labelHidden />
	{#snippet footer()}
		{#if next}
			<Button
				size="lg"
				class="h-auto min-h-14 basis-full py-2"
				onclick={() => void startItem(next)}
			>
				<span class="line-clamp-2 min-w-0 text-base/5 whitespace-normal">
					Următorul: <span lang="en">{next.name}</span>
				</span>
			</Button>
		{/if}
		<Button
			size={next ? 'default' : 'lg'}
			variant={next ? 'outline' : 'default'}
			class="basis-full"
			onclick={leave}
		>
			{logging.plan ? 'Înapoi la plan' : 'Gata'}
		</Button>
	{/snippet}
</Drawer>
