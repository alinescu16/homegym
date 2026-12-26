<script lang="ts">
	import type { Snippet } from 'svelte';
	import {
		Dialog,
		DialogBackdrop,
		DialogClose,
		DialogContent,
		DialogDescription,
		DialogTitle
	} from '@ui-sdk/svelte/dialog';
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
</script>

<Dialog bind:open>
	<DialogBackdrop
		class="fixed inset-0 bg-black/60 transition-opacity duration-180 data-ending-style:opacity-0 data-starting-style:opacity-0"
	/>
	<!-- Centred in what the on-screen keyboard leaves free. -->
	<DialogContent
		class="fixed inset-0 bottom-(--keyboard-inset,0px) m-auto flex h-fit max-h-[calc(var(--visual-viewport-height,100dvh)-2rem)] w-[calc(100%-2rem)] max-w-md flex-col rounded-lg border bg-popover text-popover-foreground transition-[opacity,scale] duration-180 ease-out outline-none data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0"
	>
		<header class="flex flex-col gap-1 py-4 pr-16 pl-4">
			<DialogTitle class="text-lg font-semibold text-balance wrap-break-word">{title}</DialogTitle>
			{#if description}
				<DialogDescription class="text-sm text-pretty text-muted-foreground">
					{description}
				</DialogDescription>
			{/if}
		</header>
		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-4">
			{@render children()}
		</div>
		{#if footer}
			<footer class="flex flex-wrap justify-end gap-3 border-t p-4">{@render footer()}</footer>
		{/if}
		<DialogClose aria-label="Închide">
			{#snippet render({ props })}
				<Button {...props} variant="ghost" size="icon" class="absolute top-2 right-2">
					<X aria-hidden="true" />
				</Button>
			{/snippet}
		</DialogClose>
	</DialogContent>
</Dialog>
