<script lang="ts">
	import type { Logging } from '#lib/client/logging.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import { formatKg } from '#lib/domain/format.js';
	import type { LogSet, Pace } from '#lib/domain/log.js';
	import { repsChanges, repsValue } from '#lib/domain/logging.js';
	import LogWheels from './LogWheels.svelte';

	type Props = { logging: Logging };

	let { logging }: Props = $props();

	type Shown = { set: LogSet; number: number };

	let open = $state(false);
	let id = $state<string | null>(null);
	/** The weight before any change, which other sets may share. */
	let oldWeightG = $state<number | null>(null);

	const found = $derived.by((): Shown | null => {
		const sets = logging.entry?.sets ?? [];
		const index = sets.findIndex((set) => set.id === id);
		return index === -1 ? null : { set: sets[index], number: logging.firstNumber + index };
	});
	/** A deleted set stays drawn while the drawer closes. */
	let last = $state.raw<Shown | null>(null);
	const shown = $derived(found ?? last);
	const set = $derived(shown?.set);

	$effect.pre(() => {
		if (found) last = found;
		else open = false;
	});

	export function show(setId: string) {
		id = setId;
		oldWeightG = found?.set.weightG ?? null;
		open = true;
	}

	const others = $derived(
		oldWeightG === null
			? []
			: (logging.entry?.sets ?? []).filter(
					(other) => other.id !== id && other.weightG === oldWeightG
				)
	);

	function changeAll(weightG: number | null) {
		for (const other of others) logging.editSet(other.id, { weightG });
		oldWeightG = weightG;
	}

	function remove(setId: string) {
		open = false;
		logging.removeSet(setId);
	}
</script>

<Drawer bind:open title={`Setul ${shown?.number ?? ''}`}>
	{#if set}
		<!-- Turning a wheel must not pull the sheet down. -->
		<div data-drawer-no-drag>
			<LogWheels
				{logging}
				reps={logging.countsReps
					? {
							label: 'Repetări',
							value: repsValue(set),
							onchange: (value: string) => logging.editSet(set.id, repsChanges(value))
						}
					: undefined}
				failureReps={set.toFailure
					? {
							value: set.reps,
							onchange: (reps: number | null) => logging.editSet(set.id, { reps })
						}
					: undefined}
				weight={logging.hasWeight
					? {
							label: 'Greutate',
							valueG: set.weightG,
							onchange: (weightG: number) => logging.editSet(set.id, { weightG })
						}
					: undefined}
				duration={{
					valueMs: set.durationMs,
					onchange: (durationMs: number) => logging.editSet(set.id, { durationMs })
				}}
				pace={logging.logType === 'walk'
					? {
							value: set.pace ?? 'easy',
							onchange: (pace: Pace) => logging.editSet(set.id, { pace })
						}
					: undefined}
			/>
		</div>
	{/if}
	{#snippet footer()}
		{#if set && oldWeightG !== null && others.length}
			<!-- There from the start, so that the wheels don't move under the finger. -->
			<Button
				variant="secondary"
				class="basis-full"
				disabled={set.weightG === oldWeightG}
				onclick={() => changeAll(set.weightG)}
			>
				Schimbă la toate seturile cu {formatKg(oldWeightG)}
			</Button>
		{/if}
		<Button variant="destructive" onclick={() => set && remove(set.id)}>Șterge setul</Button>
		<Button variant="outline" onclick={() => (open = false)}>Gata</Button>
	{/snippet}
</Drawer>
