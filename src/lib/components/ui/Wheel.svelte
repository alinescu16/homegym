<script lang="ts">
	import { bindScrollPicker } from '@ui-sdk/core';
	import { Listbox, ListboxItem } from '@ui-sdk/svelte/listbox';
	import type { Option } from './types.js';
	import { keepOrLower, matchTyped } from './wheel-options.js';

	type Props = {
		label: string;
		/** Numeric values in ascending order; other values may stand among them. */
		options: Option[];
		value: string;
		/** Without it, 5 on a window taller than 700 px, else 3. */
		rows?: 3 | 5;
		onchange?: (value: string) => void;
	};

	let { label, options, value = $bindable(), rows, onchange }: Props = $props();

	const ROW_PX = 48;
	const SETTLE_MS = 250;
	const TYPING_PAUSE_MS = 1000;
	const id = $props.id();
	const selected = $derived(keepOrLower(options, value));

	// When the options change, not the person: silent.
	$effect(() => {
		if (value !== selected) value = selected;
	});

	/** Every way of choosing ends here. */
	function choose(next: string | null | undefined): void {
		if (next == null || next === selected) return;
		value = next;
		navigator.vibrate?.(5);
		onchange?.(next);
	}

	/**
	 * The picker misses a value set from code just after a scroll, and would go
	 * on showing another number than the one it holds. Binding it again puts the
	 * wheel at the value, silently.
	 */
	function followScroll(list: HTMLElement): () => void {
		const bind = () =>
			bindScrollPicker(list, { onSelect: (index) => choose(options[index]?.value) });
		let unbind = bind();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const settle = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				const index = options.findIndex((option) => option.value === selected);
				if (Math.abs(list.scrollTop / ROW_PX - index) < 0.75) return;
				unbind();
				unbind = bind();
			}, SETTLE_MS);
		};
		list.addEventListener('scroll', settle);
		$effect(() => {
			if (selected) settle();
		});
		return () => {
			clearTimeout(timer);
			list.removeEventListener('scroll', settle);
			unbind();
		};
	}

	/**
	 * The jump to `scroll-initial-target` is a scroll without a `scrollend`: the
	 * picker would wait for the end and miss the next values.
	 */
	function endFirstScroll(list: HTMLElement): () => void {
		const onscroll = () => {
			const index = options.findIndex((option) => option.value === selected);
			// Off its row it is a finger's scroll, which ends by itself.
			if (Math.abs(list.scrollTop - index * ROW_PX) < 1) list.dispatchEvent(new Event('scrollend'));
		};
		list.addEventListener('scroll', onscroll, { once: true });
		return () => list.removeEventListener('scroll', onscroll);
	}

	/** Instead of the listbox's own typing, which goes from 12 to 30 at "3". */
	function typeNumbers(list: HTMLElement): () => void {
		let typed = '';
		let typedAt = -Infinity;
		const onkeydown = (event: KeyboardEvent) => {
			if (!/^[\d.,]$/.test(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
			event.preventDefault();
			event.stopPropagation();
			if (event.timeStamp - typedAt > TYPING_PAUSE_MS) typed = '';
			typed += event.key.replace('.', ',');
			typedAt = event.timeStamp;
			choose(matchTyped(options, typed)?.value);
		};
		list.addEventListener('keydown', onkeydown, { capture: true });
		return () => list.removeEventListener('keydown', onkeydown, { capture: true });
	}
</script>

<div class="wheel" style:--rows={rows}>
	<div id="{id}-label" class="label">{label}</div>
	<div data-own-drag class="window">
		<Listbox
			aria-labelledby="{id}-label"
			value={selected}
			loop={false}
			keepInView={false}
			onValueChange={(next: string | null) => choose(next)}
			{@attach followScroll}
			{@attach endFirstScroll}
			{@attach typeNumbers}
		>
			{#each options as option (option.value)}
				<ListboxItem value={option.value} label={option.label}>
					<span>{option.label}</span>
					{#if option.hint}<small>{option.hint}</small>{/if}
				</ListboxItem>
			{/each}
		</Listbox>
	</div>
</div>

<style>
	.wheel {
		--rows: 3;
		width: 100%;
		min-width: 0;
		max-width: 16rem;
		margin-inline: auto;
		/* With the page's 16 px margin, a finger has 24 px at each edge to scroll the page. */
		padding: 4px 8px;
		border-radius: var(--radius-lg, 12px);
	}

	@media (height > 700px) {
		.wheel {
			--rows: 5;
		}
	}

	.wheel:has(:global([role='option']:focus-visible)) {
		outline: 2px solid var(--ring);
	}

	.label {
		/* A long one may use the padding too, instead of a second line. */
		margin-inline: -8px;
		padding-bottom: 4px;
		text-align: center;
		font-size: 14px;
		line-height: 20px;
		font-weight: 500;
	}

	.window {
		position: relative;
	}

	/* The two hairlines around the middle row. */
	.window::after {
		content: '';
		position: absolute;
		inset: calc((var(--rows) - 1) * 24px) 0;
		border-block: 1px solid var(--border);
		pointer-events: none;
	}

	.window :global {
		[role='listbox'] {
			height: calc(var(--rows) * 48px);
			padding-block: calc((var(--rows) - 1) * 24px);
			overflow: hidden auto;
			scroll-snap-type: y mandatory;
			overscroll-behavior: contain;
			touch-action: pan-y;
			scrollbar-width: none;
			cursor: grab;
			user-select: none;
			/* Softens rows as they come and go; a row at rest lies inside it. */
			mask-image: linear-gradient(transparent, #000 12px calc(100% - 12px), transparent);
		}

		[role='listbox']:active {
			cursor: grabbing;
		}

		/* --d: how many rows away from the middle, set by the picker in every frame.
		   Only transform and colour follow it: the picker measures the rows. */
		[role='option'] {
			--d: max(var(--picker-offset, 1), -1 * var(--picker-offset, 1));
			position: relative;
			display: flex;
			align-items: center;
			justify-content: center;
			height: 48px;
			scroll-snap-align: center;
			outline: none;
			font-size: 28px;
			font-weight: 500;
			line-height: 1;
			white-space: nowrap;
			color: color-mix(
				in oklab,
				var(--muted-foreground) calc(min(var(--d), 1) * 100%),
				var(--foreground)
			);
		}

		[role='option'][aria-selected='true'] {
			--d: max(var(--picker-offset, 0), -1 * var(--picker-offset, 0));
			/* Right in the server's HTML too, before the picker takes over. */
			scroll-initial-target: nearest;
		}

		/* The text scales, not the row, which stays 48 px high to the finger. A hint
		   stands under the number, which makes room for it, so that numbers stay in one
		   column. Only the middle row shows its hint. */
		span {
			transform: translateY(calc(var(--hint, 0) * -7px))
				scale(calc(1 - min(var(--d), 1) * 0.3 - min(max(var(--d) - 1, 0), 1) * 0.1));
		}

		[role='option']:has(small) {
			--hint: calc(1 - min(var(--d) * 2, 1));
		}

		small {
			position: absolute;
			inset: auto 0 4px;
			text-align: center;
			font-size: 12px;
			font-weight: 400;
			color: var(--muted-foreground);
			opacity: var(--hint);
		}
	}
</style>
