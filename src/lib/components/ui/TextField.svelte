<script lang="ts">
	import { untrack } from 'svelte';
	import { Field, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { Textarea } from '@ui-sdk/svelte/textarea';

	type Props = {
		label: string;
		value: string;
		placeholder?: string;
		unit?: string;
		error?: string;
		inputmode?: 'text' | 'decimal';
		maxlength?: number;
		/** Grows with the text; Enter starts a new line. */
		multiline?: boolean;
		/** At every letter, unlike `oncommit`. */
		oninput?: (value: string) => void;
		oncommit?: (value: string) => void;
		onenter?: () => void;
	};

	let {
		label,
		value = $bindable(),
		placeholder,
		unit,
		error,
		inputmode = 'text',
		maxlength,
		multiline = false,
		oninput,
		oncommit,
		onenter
	}: Props = $props();

	const BOX =
		'block w-full rounded-sm border border-input bg-card px-3 text-base outline-offset-2 outline-ring placeholder:text-muted-foreground focus-visible:outline-2 aria-invalid:border-destructive';

	let committed = untrack(() => value);

	function commit() {
		if (value === committed) return;
		oncommit?.(value);
		// Read after the callback, which may have rewritten the text.
		committed = value;
	}
</script>

<Field class="flex flex-col gap-2" invalid={error ? true : undefined}>
	<FieldLabel class="w-fit text-sm font-medium">{label}</FieldLabel>
	<div class="relative">
		{#if multiline}
			<Textarea
				bind:value
				{placeholder}
				{maxlength}
				autoResize
				rows={2}
				class={[BOX, 'max-h-40 min-h-18 resize-none py-2.5']}
				onfocus={() => (committed = value)}
				onblur={commit}
				oninput={() => oninput?.(value)}
			/>
		{:else}
			<Input
				bind:value
				{placeholder}
				{inputmode}
				{maxlength}
				oninput={() => oninput?.(value)}
				autocomplete="off"
				class={[BOX, 'h-11', unit && 'pr-10']}
				onfocus={() => (committed = value)}
				onblur={commit}
				onkeydown={(event: KeyboardEvent) => {
					if (event.key !== 'Enter' || event.isComposing) return;
					// When `onenter` closes a drawer, the key would press the button that gets the focus.
					if (onenter) event.preventDefault();
					commit();
					onenter?.();
				}}
			/>
		{/if}
		{#if unit}
			<span
				class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
			>
				{unit}
			</span>
		{/if}
	</div>
	{#if error}
		<FieldError match class="text-sm text-destructive">{error}</FieldError>
	{/if}
</Field>
