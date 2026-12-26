<script lang="ts">
	import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/svelte/menu';
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import { Button } from './button/index.js';

	type Props = {
		/** The name of the button that opens it. */
		label: string;
		items: { value: string; label: string }[];
		onselect: (value: string) => void;
	};

	let { label, items, onselect }: Props = $props();
</script>

<Menu onAction={(value: string) => onselect(value)}>
	<MenuTrigger aria-label={label}>
		{#snippet render({ props })}
			<Button {...props} variant="ghost" size="icon">
				<EllipsisVertical aria-hidden="true" />
			</Button>
		{/snippet}
	</MenuTrigger>
	<MenuContent
		align="end"
		sideOffset={4}
		class="min-w-52 origin-(--transform-origin) rounded-lg border bg-popover p-1 text-popover-foreground transition-[opacity,scale] duration-150 ease-out outline-none data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0"
	>
		{#each items as item (item.value)}
			<MenuItem
				value={item.value}
				class="flex min-h-11 items-center rounded-sm px-3 py-2 text-base -outline-offset-2 select-none data-highlighted:bg-accent"
			>
				{item.label}
			</MenuItem>
		{/each}
	</MenuContent>
</Menu>
