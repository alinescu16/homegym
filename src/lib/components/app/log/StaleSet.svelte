<script lang="ts">
	import { untrack } from 'svelte';
	import type { Logging } from '#lib/client/logging.svelte.js';
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import DurationWheels from '#lib/components/ui/DurationWheels.svelte';
	import ActionBar from './ActionBar.svelte';

	type Props = { logging: Logging };

	let { logging }: Props = $props();

	let durationMs = $state(untrack(() => logging.targetMs));
</script>

<div class="flex flex-col gap-6 pt-8">
	<h2 class="text-center text-lg font-semibold text-balance">Setul a rămas pornit. Cât a durat?</h2>
	<DurationWheels label="Durata" unit={logging.durationUnit} bind:valueMs={durationMs} />
</div>

<ActionBar>
	<ActionButton size="xl" state="stale" onpress={() => logging.answerStale(durationMs)}>
		Salvează
	</ActionButton>
	{#snippet secondary()}
		<Button
			variant="ghost"
			class="flex-1 text-muted-foreground"
			onclick={() => logging.answerStale('unknown')}
		>
			Nu știu
		</Button>
		<Button
			variant="ghost"
			class="flex-1 text-muted-foreground"
			onclick={() => logging.answerStale('delete')}
		>
			Șterge setul
		</Button>
	{/snippet}
</ActionBar>
