<script lang="ts">
	import { Field, FieldLabel } from '@ui-sdk/svelte/field';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectItemIndicator,
		SelectTrigger,
		SelectValue
	} from '@ui-sdk/svelte/select';
	import type { Component } from 'svelte';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { Option } from './types.js';

	type Props = {
		label: string;
		options: Option[];
		value: string | null;
		placeholder?: string;
		disabled?: boolean;
		/** As wide as its value, with an icon in place of the visible label. */
		icon?: Component;
		onchange?: (value: string) => void;
	};

	let {
		label,
		options,
		value = $bindable(),
		placeholder = 'Alege…',
		disabled = false,
		icon: Icon,
		onchange
	}: Props = $props();

	// Without the hints, which the list draws itself.
	const items = $derived(options.map(({ value, label }) => ({ value, label })));
</script>

<Field class="flex flex-col gap-2">
	<FieldLabel class={Icon ? 'sr-only' : 'w-fit text-sm font-medium'}>{label}</FieldLabel>
	<Select
		{items}
		{value}
		{placeholder}
		{disabled}
		onValueChange={(next: string | null) => {
			if (next === null) return;
			value = next;
			onchange?.(next);
		}}
	>
		<SelectTrigger
			class={[
				'flex h-11 w-full items-center justify-between rounded-sm border border-input bg-card text-left data-disabled:opacity-50 data-placeholder:text-muted-foreground',
				Icon ? 'gap-1.5 px-2.5 text-sm font-medium' : 'gap-2 px-3 text-base'
			]}
		>
			{#if Icon}<Icon class="size-4 shrink-0" aria-hidden="true" />{/if}
			<SelectValue class="truncate" />
			{#if !Icon}
				<ChevronDown class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
			{/if}
		</SelectTrigger>
		<SelectContent
			sideOffset={4}
			align={Icon ? 'end' : 'center'}
			class={[
				Icon ? 'min-w-48' : 'w-(--anchor-width)',
				'max-h-(--available-height) origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-popover-foreground transition-[opacity,scale] duration-150 ease-out outline-none data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0'
			]}
		>
			{#each options as option (option.value)}
				<SelectItem
					value={option.value}
					label={option.label}
					class="flex min-h-11 items-center gap-2 rounded-sm px-3 py-2 text-base -outline-offset-2 select-none data-highlighted:bg-accent data-selected:font-medium"
				>
					<span class="min-w-0 flex-1">
						{option.label}
						{#if option.hint}
							<span class="ml-1 text-xs font-normal text-muted-foreground">{option.hint}</span>
						{/if}
					</span>
					<SelectItemIndicator><Check class="size-5" aria-hidden="true" /></SelectItemIndicator>
				</SelectItem>
			{/each}
		</SelectContent>
	</Select>
</Field>
