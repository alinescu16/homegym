<script lang="ts">
	import type { Snippet } from 'svelte';
	import { shell } from '#lib/client/shell.svelte.js';

	type Props = {
		/** The one amber button. */
		children: Snippet;
		/** Quiet ones under it; their place is kept. */
		secondary?: Snippet;
	};

	let { children, secondary }: Props = $props();

	$effect(() => {
		shell.actions = true;
		return () => (shell.actions = false);
	});
</script>

<!-- In the same place in every state of the page: the thumb finds it without looking. -->
<div
	data-shell="actions"
	class="fixed inset-x-0 bottom-0 z-10 bg-background pr-[calc(env(safe-area-inset-right)+1rem)] pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pl-[calc(env(safe-area-inset-left)+1rem)]"
>
	<div class="mx-auto flex max-w-lg flex-col gap-1 pt-3">
		{@render children()}
		<div class="flex h-11 justify-center">{@render secondary?.()}</div>
	</div>
</div>
