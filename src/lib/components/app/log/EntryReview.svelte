<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import type { Logging } from '#lib/client/logging.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import EntryNotes from './EntryNotes.svelte';
	import SetList from './SetList.svelte';
	import WhenField from './WhenField.svelte';

	type Props = { logging: Logging; onpick: (setId: string) => void };

	let { logging, onpick }: Props = $props();
</script>

<!-- The room at the end lets every control be scrolled clear of a toast. -->
<div class="mx-auto flex w-full max-w-lg flex-col gap-6 pt-2 pb-16">
	<WhenField {logging} />
	<div class="flex flex-col gap-3">
		{#if logging.entry}
			<SetList entry={logging.entry} record={logging.record} {onpick} />
		{/if}
		<Button variant="outline" onclick={() => logging.saveUnclocked()}>
			<Plus aria-hidden="true" /> Adaugă un set
		</Button>
	</div>
	<EntryNotes {logging} />
	<Button variant="destructive" class="self-start" onclick={() => logging.removeEntry()}>
		Șterge exercițiul
	</Button>
</div>
