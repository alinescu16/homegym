<script lang="ts">
	import type { Component } from 'svelte';
	import { Field, FieldLabel } from '@ui-sdk/svelte/field';
	import {
		SegmentedControl,
		SegmentedControlIndicator,
		SegmentedControlItem
	} from '@ui-sdk/svelte/segmented-control';
	import type { Option } from './types.js';

	type Props = {
		label: string;
		/** Keeps the label for screen readers only, when what is above says it. */
		labelHidden?: boolean;
		/** With an icon only that is seen, and the label is its name. */
		options: (Option & { icon?: Component })[];
		value: string;
		onchange?: (value: string) => void;
	};

	let { label, labelHidden = false, options, value = $bindable(), onchange }: Props = $props();
</script>

<Field class="flex flex-col gap-2">
	<FieldLabel class={labelHidden ? 'sr-only' : 'w-fit text-sm font-medium'}>{label}</FieldLabel>
	<SegmentedControl
		{value}
		onValueChange={(next: string | null) => {
			if (next === null) return;
			value = next;
			onchange?.(next);
		}}
		class="relative flex rounded-lg border bg-card p-1"
	>
		<SegmentedControlIndicator
			class="absolute top-0 left-0 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) translate-x-(--segmented-control-indicator-left) translate-y-(--segmented-control-indicator-top) rounded-sm border border-input bg-secondary transition-[translate] duration-150 ease-out not-data-visible:hidden"
		/>
		{#each options as option (option.value)}
			<SegmentedControlItem
				value={option.value}
				class="relative flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center rounded-sm px-2 text-sm font-medium text-muted-foreground select-none data-checked:text-foreground"
			>
				{#if option.icon}
					<option.icon class="size-5" aria-hidden="true" />
					<span class="sr-only">{option.label}</span>
				{:else}
					{option.label}
				{/if}
				{#if option.hint}
					<span class="text-xs font-normal text-muted-foreground">{option.hint}</span>
				{/if}
			</SegmentedControlItem>
		{/each}
	</SegmentedControl>
</Field>
