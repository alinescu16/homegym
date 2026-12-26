<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formatKg } from '#lib/domain/format.js';
	import { LIMITS_G } from '#lib/domain/plates.js';
	import { readWeight } from './read-weight.js';

	type Props = { taken: number[]; onadd: (weightG: number) => void };

	let { taken, onadd }: Props = $props();

	const USUAL_G = [500, 1000, 1250, 2000, 2500, 5000, 10_000, 15_000, 20_000, 25_000];

	const choices = $derived(USUAL_G.filter((grams) => !taken.includes(grams)));
	let text = $state('');
	let error = $state<string>();

	function addTyped() {
		const read = readWeight(text, LIMITS_G.plate);
		if ('error' in read) error = read.error;
		else if (taken.includes(read.grams)) error = `Ai deja discuri de ${formatKg(read.grams)}.`;
		else onadd(read.grams);
	}
</script>

<div class="flex flex-col gap-6">
	{#if choices.length}
		<ul class="grid grid-cols-3 gap-2">
			{#each choices as grams (grams)}
				<li>
					<Button variant="outline" class="w-full" onclick={() => onadd(grams)}>
						{formatKg(grams)}
					</Button>
				</li>
			{/each}
		</ul>
	{/if}
	<div class="flex flex-col gap-3">
		<TextField
			label="Altă greutate"
			unit="kg"
			inputmode="decimal"
			maxlength={12}
			{error}
			bind:value={text}
			onenter={addTyped}
		/>
		<Button variant="secondary" onclick={addTyped}>Adaugă</Button>
	</div>
</div>
