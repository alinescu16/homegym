<script lang="ts">
	import { onMount } from 'svelte';
	import {
		createTooltipController,
		Tooltip,
		TooltipContent,
		type TooltipContentState
	} from '@ui-sdk/svelte/tooltip';
	import { longPress } from '#lib/client/long-press.js';

	/**
	 * One hint for a whole list: the text in `data-tip` of a card, beside its `[data-tip-anchor]`.
	 * By mouse or focus it comes and goes with the card; held by a finger, it stays until the next
	 * tap or scroll. The cards say the same in their names, so nobody needs it.
	 */
	let { root }: { root: HTMLElement } = $props();

	const HOVER_MS = 400;
	/** Long enough to reach the hint itself. */
	const LEAVE_MS = 150;

	const tip = createTooltipController<string>();
	let shown: HTMLElement | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const cardOf = ({ target }: Event) =>
		target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;

	function show(card: HTMLElement) {
		clearTimeout(timer);
		if (shown === card || !card.isConnected || !card.dataset.tip) return;
		if (shown) tip.close();
		shown = card;
		const anchor = card.querySelector('[data-tip-anchor]') ?? card;
		void tip.open({ payload: card.dataset.tip, anchor }).then(() => {
			if (shown === card) shown = null;
		});
	}
	function hide() {
		clearTimeout(timer);
		if (shown) tip.close();
		shown = null;
	}
	function hideSoon() {
		clearTimeout(timer);
		timer = setTimeout(hide, LEAVE_MS);
	}

	onMount(() => {
		const stopHolding = longPress(cardOf, show)(root);
		const onover = (event: PointerEvent) => {
			const card = cardOf(event);
			if (event.pointerType !== 'mouse' || !card) return;
			clearTimeout(timer);
			if (card !== shown) timer = setTimeout(() => show(card), HOVER_MS);
		};
		const onout = (event: PointerEvent) => {
			const card = cardOf(event);
			const to = event.relatedTarget;
			if (event.pointerType !== 'mouse' || !card) return;
			if (!(to instanceof Node && card.contains(to))) hideSoon();
		};
		const onfocus = (event: FocusEvent) => {
			const card = cardOf(event);
			if (card?.matches(':focus-visible')) show(card);
		};
		const events = new AbortController();
		const { signal } = events;
		root.addEventListener('pointerover', onover, { signal });
		root.addEventListener('pointerout', onout, { signal });
		root.addEventListener('focusin', onfocus, { signal });
		root.addEventListener('focusout', hide, { signal });
		window.addEventListener('pointerdown', hide, { signal, capture: true });
		window.addEventListener('scroll', hide, { signal, passive: true });
		return () => {
			clearTimeout(timer);
			events.abort();
			stopHolding();
		};
	});
</script>

<Tooltip controller={tip}>
	<TooltipContent
		sideOffset={6}
		onpointerenter={() => clearTimeout(timer)}
		onpointerleave={hideSoon}
		class="z-20 max-w-64 origin-(--transform-origin) rounded-sm border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0"
	>
		{#snippet children(state: TooltipContentState<string>)}{state.payload}{/snippet}
	</TooltipContent>
</Tooltip>
