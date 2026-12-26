<script lang="ts">
	import type { Option } from './types.js';
	import Wheel from './Wheel.svelte';

	type Props = {
		label: string;
		valueMs: number;
		/** `seconds`: minutes and seconds, in steps of 5; `minutes`: from 1 to 240. */
		unit: 'seconds' | 'minutes';
		/** Nobody knows it: "—" until something is chosen. */
		empty?: boolean;
		onchange?: (ms: number) => void;
	};

	let { label, valueMs = $bindable(), unit, empty = false, onchange }: Props = $props();

	const NONE: Option = { value: 'none', label: '—' };
	const STEP_S = 5;
	const id = $props.id();

	const range = (from: number, to: number, step = 1) =>
		Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);
	/** `own`, which a clock may have measured, stays among the round ones. */
	const optionsWith = (numbers: number[], own: number, digits: number): Option[] =>
		[...new Set([...numbers, own])]
			.sort((a, b) => a - b)
			.map((n) => ({ value: String(n), label: String(n).padStart(digits, '0') }));

	const total = $derived(Math.max(0, Math.round(valueMs / 1000)));
	const seconds = $derived(total % 60);
	const minutes = $derived((total - seconds) / 60);
	const wholeMinutes = $derived(Math.max(1, Math.round(total / 60)));

	const minuteOptions = $derived(
		unit === 'minutes'
			? optionsWith(range(1, 240), wholeMinutes, 1)
			: optionsWith(range(0, 59), minutes, 1)
	);
	const secondOptions = $derived(optionsWith(range(0, 55, STEP_S), seconds, 2));

	const withNone = (options: Option[]) => (empty ? [NONE, ...options] : options);

	function change(nextMinutes: number, nextSeconds: number) {
		valueMs = (nextMinutes * 60 + nextSeconds) * 1000;
		onchange?.(valueMs);
	}
</script>

<div role="group" aria-labelledby="{id}-label" class="flex flex-col gap-1">
	<p id="{id}-label" class="text-center text-sm font-medium">{label}</p>
	<div
		class="mx-auto grid w-full max-w-lg auto-cols-fr grid-flow-col gap-x-1 text-muted-foreground"
	>
		<Wheel
			label="Minute"
			rows={3}
			options={withNone(minuteOptions)}
			value={empty ? NONE.value : String(unit === 'minutes' ? wholeMinutes : minutes)}
			onchange={(value: string) =>
				value !== NONE.value && change(Number(value), unit === 'minutes' ? 0 : seconds)}
		/>
		{#if unit === 'seconds'}
			<Wheel
				label="Secunde"
				rows={3}
				options={withNone(secondOptions)}
				value={empty ? NONE.value : String(seconds)}
				onchange={(value: string) => value !== NONE.value && change(minutes, Number(value))}
			/>
		{/if}
	</div>
</div>
