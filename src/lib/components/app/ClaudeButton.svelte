<script lang="ts">
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ClaudeMark from './ClaudeMark.svelte';

	type Props = {
		/** What is seen. */
		text: string;
		/** What it says to those who can't see the mark; holds `text`. */
		label?: string;
	} & (
		| { href: string; onclick?: never; onask?: never }
		| { onclick: () => void; href?: never; onask?: never }
		/** Asks at once; presses wait at first, as on `ActionButton`. */
		| { onask: () => void; href?: never; onclick?: never }
	);

	let { text, label, href, onclick, onask }: Props = $props();

	const look = $derived({
		variant: 'claude' as const,
		class: 'w-auto self-start',
		'aria-label': label
	});
</script>

<!-- The one look of whatever asks Claude. -->
{#if onask}
	<ActionButton state="ask" size="default" onpress={onask} {...look}>
		{@render inside()}
	</ActionButton>
{:else if href}
	<Button {href} {...look}>{@render inside()}</Button>
{:else}
	<Button {onclick} {...look}>{@render inside()}</Button>
{/if}

{#snippet inside()}
	<ClaudeMark />
	{text}
{/snippet}
