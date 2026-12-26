<script lang="ts">
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	type Props = {
		label: string;
		/** It stands above the one that adds, which is the amber one. */
		above?: boolean;
	} & (
		| { /** To where something is added. */ href: string; onstart?: never }
		| {
				/** Starts something. Presses wait at first: it takes the place of another button. */
				onstart: () => void;
				href?: never;
		  }
	);

	let { label, above = false, href, onstart }: Props = $props();

	const look = $derived({
		'data-shell': above ? 'play' : 'add',
		'aria-label': label,
		variant: above ? ('secondary' as const) : ('default' as const),
		class: [
			'fixed right-[calc(env(safe-area-inset-right)+1rem)] z-10 size-15 rounded-full p-0 shadow-lg shadow-black/50',
			above
				? 'bottom-[calc(var(--covered-height)-var(--play-height)+1rem)] border-2 border-primary text-primary'
				: 'bottom-[calc(var(--covered-height)-var(--play-height)-var(--add-height)+1rem)]',
			!above && 'hover:bg-[color-mix(in_oklch,var(--primary),var(--background)_20%)]'
		]
	});
</script>

<!-- The page and the toasts keep clear of it through `--add-height` and `--play-height`. -->
{#if onstart}
	<ActionButton state="start" guarded={!above} onpress={onstart} {...look}>
		<Play class="size-7 translate-x-0.5 fill-current" aria-hidden="true" />
	</ActionButton>
{:else}
	<Button {href} {...look}>
		<Plus class="size-7" aria-hidden="true" />
	</Button>
{/if}
