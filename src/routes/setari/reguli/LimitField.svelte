<script lang="ts">
	import NumberStepper from '#lib/components/ui/NumberStepper.svelte';

	type Props = {
		label: string;
		unit?: string;
		range: { min: number; max: number };
		limit: number;
		onchange: (limit: number) => void;
	};

	let { label, unit, range, limit, onchange }: Props = $props();

	// Its own step: a reload with the same limit must not wipe what is being typed.
	const stored = $derived(limit);
	let value = $derived<number | null>(stored);

	/** Said beside the limit that was there, which comes back. */
	function check(text: string): string | undefined {
		const typed = text.trim();
		const isWhole = /^\d+$/.test(typed) && Number(typed) >= range.min && Number(typed) <= range.max;
		if (typed === '' || isWhole) return undefined;
		return `Scrie un număr întreg între ${range.min} și ${range.max}.`;
	}
</script>

<NumberStepper
	{label}
	{unit}
	min={range.min}
	max={range.max}
	{check}
	bind:value
	onchange={(next: number | null) => {
		if (next === null) value = stored;
		else if (next !== stored) onchange(next);
	}}
/>
