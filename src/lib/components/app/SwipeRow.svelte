<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { wayOf } from '#lib/client/pull.js';
	import { sideways } from '#lib/client/sideways.js';
	import { goesFar, isAtEdge, isFar } from '#lib/client/swipe.js';

	type Props = {
		onremove: () => void;
		children: Snippet;
		/** Something else moves it now. */
		disabled?: boolean;
		class?: ClassValue;
		/** Of what moves; it needs a background, to cover the red. */
		contentClass?: ClassValue;
	};

	let {
		onremove,
		children,
		disabled = false,
		class: className,
		contentClass = 'bg-background'
	}: Props = $props();

	const SLIDE_MS = 160;

	let offset = $state(0);
	let width = $state(1);
	/** `sliding`: on its way back, or out. */
	let phase = $state<'still' | 'held' | 'sliding'>('still');
	const isReady = $derived(isFar(offset, width));

	function gesture(row: HTMLElement) {
		let timer: ReturnType<typeof setTimeout> | undefined;

		function slide(to: number, then?: () => void) {
			phase = 'sliding';
			offset = to;
			const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
			timer = setTimeout(
				() => {
					then?.();
					phase = 'still';
					offset = 0;
				},
				isCalm ? 0 : SLIDE_MS
			);
		}
		const stop = sideways(row, {
			capture: true,
			accepts: ({ clientX, pointerType }) =>
				phase !== 'sliding' && (pointerType === 'mouse' || !isAtEdge(clientX, innerWidth)),
			decide: (dx, dy) => {
				const way = wayOf(dx, dy);
				return disabled ? false : way && way !== 'vertical';
			},
			onmove: (dx) => {
				if (phase !== 'held') width = row.offsetWidth;
				phase = 'held';
				offset = dx;
			},
			onend: (dx, speed) => {
				const isOut = speed !== null && goesFar(dx, width, speed);
				slide(isOut ? Math.sign(dx) * width : 0, isOut ? onremove : undefined);
			}
		});
		// A link or a picture would be dragged away by a mouse.
		const ondragstart = (event: Event) => event.preventDefault();
		row.addEventListener('dragstart', ondragstart);
		return () => {
			stop();
			row.removeEventListener('dragstart', ondragstart);
			clearTimeout(timer);
		};
	}
</script>

<!-- For those who don't swipe, the same is behind a button. -->
<div
	{@attach gesture}
	data-own-drag
	data-swipe={phase}
	class={['relative touch-pan-y touch-pinch-zoom overflow-hidden', className]}
>
	{#if phase !== 'still'}
		<div
			aria-hidden="true"
			class={[
				'absolute inset-0 flex items-center bg-destructive px-5 text-background',
				offset < 0 && 'justify-end'
			]}
		>
			<Trash
				data-ready={isReady || undefined}
				class={['size-6 transition-transform duration-150', isReady && 'scale-140']}
			/>
		</div>
	{/if}
	<div
		class={[
			'relative',
			contentClass,
			phase === 'sliding' && 'transition-transform duration-150 motion-reduce:transition-none'
		]}
		style:transform={phase === 'still' ? undefined : `translateX(${offset}px)`}
	>
		{@render children()}
	</div>
</div>
