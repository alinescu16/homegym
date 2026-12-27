<script lang="ts">
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ClaudeMark from './ClaudeMark.svelte';

	type Props = {
		/** What is seen. */
		text: string;
	} & (
		| { onclick: () => void; onask?: never }
		/** Asks at once; presses wait at first, as on `ActionButton`. */
		| { onask: () => void; onclick?: never }
	);

	let { text, onclick, onask }: Props = $props();

	const look = $derived({
		variant: 'claude' as const,
		class: 'w-auto self-start'
	});
</script>

<!-- The one look of whatever asks Claude. -->
{#if onask}
	<ActionButton state="ask" size="default" onpress={onask} {...look}>
		{@render inside()}
	</ActionButton>
{:else}
	<Button {onclick} {...look}>{@render inside()}</Button>
{/if}

{#snippet inside()}
	<ClaudeMark />
	{text}
{/snippet}
