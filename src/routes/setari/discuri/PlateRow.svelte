<script lang="ts">
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { Button } from '#lib/components/ui/button/index.js';
	import NumberStepper from '#lib/components/ui/NumberStepper.svelte';
	import { formatKg } from '#lib/domain/format.js';
	import { MAX_PLATE_COUNT, type Plate } from '#lib/domain/plates.js';

	type Props = { plate: Plate; onchange: (count: number) => void; onremove: () => void };

	let { plate, onchange, onremove }: Props = $props();

	// Its own step: a reload with the same count must not wipe what is being typed.
	const stored = $derived(plate.count);
	let count = $derived<number | null>(stored);

	/** Said beside the count that was there, which comes back. */
	function check(text: string): string | undefined {
		const typed = text.trim();
		if (typed === '' || (/^\d+$/.test(typed) && Number(typed) <= MAX_PLATE_COUNT)) return undefined;
		return `Scrie un număr întreg între 0 și ${MAX_PLATE_COUNT}.`;
	}
</script>

<li class="flex items-start justify-between gap-3 py-3 md:justify-start">
	<NumberStepper
		label={`Discuri de ${formatKg(plate.weightG)}`}
		min={0}
		max={MAX_PLATE_COUNT}
		{check}
		bind:value={count}
		onchange={(next: number | null) => {
			if (next === null) count = stored;
			else if (next !== stored) onchange(next);
		}}
	/>
	<Button
		variant="ghost"
		size="icon"
		class="mt-7"
		aria-label={`Scoate discurile de ${formatKg(plate.weightG)}`}
		onclick={onremove}
	>
		<Trash2 aria-hidden="true" />
	</Button>
</li>
