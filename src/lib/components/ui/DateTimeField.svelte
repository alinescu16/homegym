<script lang="ts">
	import { untrack } from 'svelte';
	import { DateInput } from '@ui-sdk/svelte/date-input';
	import { Field, FieldLabel } from '@ui-sdk/svelte/field';
	import { TimeInput } from '@ui-sdk/svelte/time-input';
	import { atTime, dayOf, timeOf } from '#lib/domain/day.js';

	type Props = {
		label: string;
		valueMs: number;
		tz: string;
		/** Later than this is refused. */
		maxMs: number;
		onchange?: (ms: number) => void;
	};

	let { label, valueMs = $bindable(), tz, maxMs, onchange }: Props = $props();

	const id = $props.id();

	// What is typed; null while a part of it is missing.
	let day = $state<string | null>(untrack(() => dayOf(valueMs, tz)));
	let time = $state<string | null>(untrack(() => timeOf(valueMs, tz)));

	const typedMs = $derived(day && time ? atTime(day, time, tz) : null);
	const error = $derived(
		typedMs !== null && typedMs > maxMs ? 'Alege un moment din trecut.' : undefined
	);

	function commit() {
		if (typedMs === null || error || typedMs === valueMs) return;
		valueMs = typedMs;
		onchange?.(typedMs);
	}

	const BOX = [
		'flex h-11 items-center rounded-sm border border-input bg-card px-3 text-base outline-offset-2 outline-ring has-[input:focus-visible]:outline-2',
		'[&_input]:h-11 [&_input]:min-w-0 [&_input]:bg-transparent [&_input]:text-center [&_input]:outline-none'
	];
</script>

<div role="group" aria-labelledby="{id}-label" class="flex flex-col gap-2">
	<p id="{id}-label" class="text-sm font-medium">{label}</p>
	<div class="flex flex-wrap gap-3">
		<Field>
			<FieldLabel class="sr-only">Ziua</FieldLabel>
			<DateInput
				bind:value={() => day, (next: string | null) => ((day = next), commit())}
				locale="ro"
				aria-describedby={error && `${id}-error`}
				class={[BOX, error && 'border-destructive']}
			/>
		</Field>
		<Field>
			<FieldLabel class="sr-only">Ora</FieldLabel>
			<TimeInput
				bind:value={() => time, (next: string | null) => ((time = next), commit())}
				locale="ro"
				hourCycle={24}
				aria-describedby={error && `${id}-error`}
				class={[BOX, error && 'border-destructive']}
			/>
		</Field>
	</div>
	{#if error}
		<p id="{id}-error" role="alert" class="text-sm text-destructive">{error}</p>
	{/if}
</div>
