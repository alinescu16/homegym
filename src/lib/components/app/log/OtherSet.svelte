<script lang="ts">
	import { page } from '$app/state';
	import type { Logging, OtherSet } from '#lib/client/logging.svelte.js';
	import AlertDialog from '#lib/components/ui/AlertDialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import DurationWheels from '#lib/components/ui/DurationWheels.svelte';

	type Props = { logging: Logging };

	let { logging }: Props = $props();

	/** Stays drawn while the dialog closes. */
	let last = $state.raw<OtherSet | null>(null);
	let durationMs = $state(0);
	$effect.pre(() => {
		const { other } = logging;
		if (!other) return;
		last = other;
		durationMs = other.targetMs;
	});

	const name = $derived(
		last && (page.data.exercises?.[last.entry.exerciseId]?.name ?? last.entry.exerciseName)
	);
	const cancel = (open: boolean) => {
		if (!open) logging.leaveOther();
	};
</script>

<!-- Another exercise runs, and Start was pressed here. -->
<AlertDialog
	bind:open={() => logging.other?.stale === false, cancel}
	title={`Ai un set pornit la ${name}. Îl opresc?`}
	confirmLabel="Oprește și continuă"
	cancelLabel="Înapoi"
	onconfirm={() => logging.stopOther()}
/>

<Drawer
	bind:open={() => logging.other?.stale === true, cancel}
	title="Setul a rămas pornit. Cât a durat?"
	description={name ?? undefined}
>
	{#if last}
		<!-- Turning a wheel must not pull the sheet down. -->
		<div data-drawer-no-drag>
			<DurationWheels label="Durata" unit={last.durationUnit} bind:valueMs={durationMs} />
		</div>
	{/if}
	{#snippet footer()}
		<Button size="lg" class="basis-full" onclick={() => logging.stopOther(durationMs)}>
			Salvează
		</Button>
		<Button
			variant="ghost"
			class="text-muted-foreground"
			onclick={() => logging.stopOther('unknown')}
		>
			Nu știu
		</Button>
		<Button
			variant="ghost"
			class="text-muted-foreground"
			onclick={() => logging.stopOther('delete')}
		>
			Șterge setul
		</Button>
	{/snippet}
</Drawer>
