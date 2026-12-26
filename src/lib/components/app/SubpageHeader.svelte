<script lang="ts">
	import type { Snippet } from 'svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import { Button } from '#lib/components/ui/button/index.js';

	type Props = {
		title: string;
		/** The language of the title, when it isn't Romanian. */
		titleLang?: string;
		back: string;
		/** `back` is the page before this one: going back in the history keeps its scroll position. */
		backInHistory?: boolean;
		actions?: Snippet;
	};

	let { title, titleLang, back, backInHistory = false, actions }: Props = $props();

	function goBack(event: MouseEvent) {
		if (!backInHistory || event.ctrlKey || event.metaKey || event.shiftKey) return;
		event.preventDefault();
		history.back();
	}
</script>

<!-- The negative margins line the icons up with the page margins. -->
<header class={['-ml-3 flex items-center gap-1', actions && '-mr-3']}>
	<Button href={back} variant="ghost" size="icon" aria-label="Înapoi" onclick={goBack}>
		<ArrowLeft aria-hidden="true" />
	</Button>
	<h1
		lang={titleLang}
		class="line-clamp-2 min-w-0 flex-1 text-lg font-semibold text-balance wrap-break-word first-letter:uppercase"
	>
		{title}
	</h1>
	{@render actions?.()}
</header>
