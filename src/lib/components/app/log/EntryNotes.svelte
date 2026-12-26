<script lang="ts">
	import type { Logging } from '#lib/client/logging.svelte.js';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import type { Option } from '#lib/components/ui/types.js';
	import type { Feel } from '#lib/domain/log.js';

	type Props = {
		logging: Logging;
		/** When the title above asks the question. */
		labelHidden?: boolean;
	};

	let { logging, labelHidden = false }: Props = $props();

	const FEELS: Option[] = [
		{ value: 'easy', label: 'Ușor' },
		{ value: 'right', label: 'Potrivit' },
		{ value: 'hard', label: 'Prea greu' }
	];
	const MAX_NOTE = 500;
</script>

<div class="flex flex-col gap-4">
	<SegmentedControl
		label="Cum a fost?"
		{labelHidden}
		options={FEELS}
		value={logging.entry?.feel ?? ''}
		onchange={(value: string) => logging.editEntry({ feel: value as Feel })}
	/>
	<!-- Saved at every letter: the page may close before the field loses the focus. -->
	<TextField
		label="Notă"
		multiline
		maxlength={MAX_NOTE}
		value={logging.entry?.note ?? ''}
		oninput={(note: string) => logging.editEntry({ note })}
	/>
</div>
