<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import {
		Drawer,
		DrawerBackdrop,
		DrawerClose,
		DrawerContent,
		DrawerDescription,
		DrawerTitle
	} from '@ui-sdk/svelte/drawer';
	import X from '@lucide/svelte/icons/x';
	import { Button } from './button/index.js';

	type Props = {
		open: boolean;
		title: string;
		description?: string;
		children: Snippet;
		footer?: Snippet;
	};

	let { open = $bindable(), title, description, children, footer }: Props = $props();

	const wide = new MediaQuery('min-width: 768px', false);
</script>

<!-- A sheet from the bottom on the phone, from the right on the tablet. The spring takes
     longer than `response` to come to rest: 0.11 ends within 200 ms. -->
<Drawer bind:open side={wide.current ? 'right' : 'bottom'} physics={{ response: 0.11 }}>
	<DrawerBackdrop class="fixed inset-0 bg-black/60" />
	<DrawerContent
		class="flex flex-col border-border bg-popover text-popover-foreground outline-none data-[side=bottom]:max-h-[85dvh] data-[side=bottom]:w-full data-[side=bottom]:rounded-t-lg data-[side=bottom]:border-t data-[side=right]:h-dvh data-[side=right]:w-105 data-[side=right]:max-w-full data-[side=right]:border-l data-[side=right]:pt-[env(safe-area-inset-top)] data-[side=right]:pr-[env(safe-area-inset-right)]"
	>
		{#if !wide.current}
			<div aria-hidden="true" class="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-input"></div>
		{/if}
		<header class="flex items-start gap-2 py-2 pr-2 pl-4">
			<div class="flex min-w-0 flex-1 flex-col gap-1 py-2">
				<DrawerTitle class="text-lg font-semibold text-balance wrap-break-word">
					{title}
				</DrawerTitle>
				{#if description}
					<DrawerDescription class="text-sm text-pretty text-muted-foreground">
						{description}
					</DrawerDescription>
				{/if}
			</div>
			<DrawerClose aria-label="Închide">
				{#snippet render({ props })}
					<Button {...props} variant="ghost" size="icon"><X aria-hidden="true" /></Button>
				{/snippet}
			</DrawerClose>
		</header>
		<div
			class={[
				'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-4',
				!footer && 'pb-[calc(env(safe-area-inset-bottom)+1rem)]'
			]}
		>
			{@render children()}
		</div>
		{#if footer}
			<footer
				class="flex flex-wrap gap-3 border-t p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] *:grow"
			>
				{@render footer()}
			</footer>
		{/if}
	</DrawerContent>
</Drawer>
