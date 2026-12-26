<script lang="ts">
	import TextField from '#lib/components/ui/TextField.svelte';
	import { formatKgNumber } from '#lib/domain/format.js';
	import { readWeight } from './read-weight.js';

	type Props = {
		label: string;
		grams: number | null;
		limits: { min: number; max: number };
		placeholder: string;
		onchange: (grams: number | null) => void;
	};

	let { label, grams, limits, placeholder, onchange }: Props = $props();

	const show = (value: number | null) => (value === null ? '' : formatKgNumber(value));

	// Its own step: a reload with the same weight must not wipe what is being typed.
	const stored = $derived(grams);
	let text = $derived(show(stored));
	let error = $state<string>();

	function commit() {
		const read = text.trim() === '' ? { grams: null } : readWeight(text, limits);
		error = 'error' in read ? read.error : undefined;
		if ('error' in read) return;
		text = show(read.grams);
		if (read.grams !== stored) onchange(read.grams);
	}
</script>

<TextField
	{label}
	{placeholder}
	{error}
	unit="kg"
	inputmode="decimal"
	maxlength={12}
	bind:value={text}
	oncommit={commit}
/>
