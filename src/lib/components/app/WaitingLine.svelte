<script lang="ts">
	import { log } from '#lib/client/log.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { countText } from '#lib/domain/format.js';

	/** `inline`: in the page, which then has no fixed one over its controls. */
	let { inline = false }: { inline?: boolean } = $props();

	const text = $derived.by(() => {
		if (!log.failing || !log.waiting) return null;
		const sets = log.waitingSets;
		if (sets === 0) return 'Modificările așteaptă conexiunea';
		return `${countText(sets, 'set', 'seturi')} așteaptă conexiunea`;
	});
</script>

<!-- The live region is always there, so that its first text is read too. -->
<div
	role="status"
	class={inline
		? 'mx-auto w-full max-w-lg'
		: 'fixed right-0 bottom-(--tabs-height) left-0 z-10 md:left-(--tabs-width)'}
>
	{#if text}
		<div
			data-shell={inline ? undefined : 'waiting'}
			class={[
				'flex items-center justify-between gap-3 bg-card text-sm',
				inline
					? 'h-11 rounded-sm pl-4'
					: 'h-(--waiting-height) border-t pr-[calc(env(safe-area-inset-right)+0.25rem)] pl-[calc(env(safe-area-inset-left)+1rem)]'
			]}
		>
			<span class="min-w-0 truncate">{text}</span>
			<Button variant="ghost" onclick={() => log.retry()}>Încearcă acum</Button>
		</div>
	{/if}
</div>
