<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setScreen, type Screen } from '#lib/client/screen.svelte.js';

	type Props = {
		href: string;
		url: Screen['url'];
		isShown: boolean;
		/** Where it stands while it isn't shown; null is too far for a finger. */
		side: 'before' | 'after' | null;
		/** How far it is scrolled then. */
		y: number;
		/** Of what is in it, the same as of any page. */
		class: string;
		children: Snippet;
	};

	let { href, url, isShown, side, y, class: className, children }: Props = $props();

	setScreen({
		get isShown() {
			return isShown;
		},
		get url() {
			return url;
		}
	});

	/** A box of its own as large as the window, in which the search field sticks as it does there. */
	const scrolled = (box: HTMLElement) => {
		if (!isShown) box.scrollTop = y;
	};
</script>

<div
	{@attach scrolled}
	data-screen={href}
	data-side={isShown ? undefined : side}
	inert={!isShown}
	aria-hidden={!isShown || undefined}
>
	<div data-screen-content class={className}>{@render children()}</div>
</div>
