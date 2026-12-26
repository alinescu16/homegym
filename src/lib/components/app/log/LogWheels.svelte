<script lang="ts">
	import type { Logging } from '#lib/client/logging.svelte.js';
	import DurationWheels from '#lib/components/ui/DurationWheels.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import type { Option } from '#lib/components/ui/types.js';
	import Wheel from '#lib/components/ui/Wheel.svelte';
	import type { Pace } from '#lib/domain/log.js';
	import { FAILURE, NO_REPS, REPS_OPTIONS } from '#lib/domain/logging.js';
	import { isOneEnd, platesText, weightOptions } from '#lib/domain/plates.js';
	import FailureReps from './FailureReps.svelte';

	/** Each is shown only if given. */
	type Props = {
		logging: Logging;
		reps?: { label: string; value: string; onchange: (value: string) => void };
		/** After "to failure". */
		failureReps?: { value: number | null; onchange: (reps: number | null) => void };
		weight?: { label: string; valueG: number | null; onchange: (weightG: number) => void };
		duration?: { valueMs: number | null; onchange: (ms: number) => void };
		pace?: { value: Pace; onchange: (pace: Pace) => void };
	};

	let { logging, reps, failureReps, weight, duration, pace }: Props = $props();

	const NONE: Option = { value: NO_REPS, label: '—' };
	const PACES: Option[] = [
		{ value: 'easy', label: 'Ușor' },
		{ value: 'brisk', label: 'Vioi' }
	];

	// What a set lacks is shown as lacking, never as a number that wasn't saved.
	const repsOptions = $derived(reps?.value === NO_REPS ? [NONE, ...REPS_OPTIONS] : REPS_OPTIONS);
	const weights = $derived([
		...(weight?.valueG === null ? [NONE] : []),
		...weightOptions(logging.weights, {
			barCounted: logging.barCounted,
			keepG: weight?.valueG ?? null
		})
	]);
	const plates = $derived(
		platesText(logging.weights.find(({ weightG }) => weightG === weight?.valueG)?.perEnd ?? [])
	);
	const oneEnd = $derived(isOneEnd(logging.load));
</script>

<div class="flex flex-col gap-3">
	<!-- What counts comes first: the time, unless there are reps. -->
	{#if !reps}{@render time()}{/if}
	{#if reps || weight}
		<div class="mx-auto grid w-full max-w-lg auto-cols-fr grid-flow-col gap-x-1">
			{#if reps}
				<div class="row-span-2 grid min-w-0 grid-rows-subgrid gap-y-1">
					<Wheel
						label={reps.label}
						rows={3}
						options={repsOptions}
						value={reps.value}
						onchange={(value: string) => value !== NO_REPS && reps.onchange(value)}
					/>
					<button
						type="button"
						aria-pressed={reps.value === FAILURE}
						class="mx-auto flex h-11 items-center rounded-full border border-input px-4 text-sm font-medium aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
						onclick={() => reps.value !== FAILURE && reps.onchange(FAILURE)}
					>
						to failure
					</button>
				</div>
			{/if}
			{#if weight}
				<div class="row-span-2 grid min-w-0 grid-rows-subgrid gap-y-1">
					<Wheel
						label={weight.label}
						rows={3}
						options={weights}
						value={weight.valueG === null ? NO_REPS : String(weight.valueG)}
						onchange={(value: string) => value !== NO_REPS && weight.onchange(Number(value))}
					/>
					<p
						class="flex min-h-11 items-center justify-center text-center text-sm text-balance text-muted-foreground"
					>
						{#if plates}{oneEnd ? 'Discuri' : 'Pe fiecare parte'}: {plates}{/if}
					</p>
				</div>
			{/if}
		</div>
	{/if}
	{#if failureReps}
		<FailureReps {...failureReps} />
	{/if}
	{#if pace}
		<div class="mx-auto w-full max-w-sm">
			<SegmentedControl
				label="Ritm"
				labelHidden
				options={PACES}
				value={pace.value}
				onchange={(value: string) => pace.onchange(value as Pace)}
			/>
		</div>
	{/if}
	{#if reps}{@render time()}{/if}
</div>

{#snippet time()}
	{#if duration}
		<DurationWheels
			label="Durata"
			unit={logging.durationUnit}
			valueMs={duration.valueMs ?? 0}
			empty={duration.valueMs === null}
			onchange={duration.onchange}
		/>
	{/if}
{/snippet}
