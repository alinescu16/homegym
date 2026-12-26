<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { formatClock } from '#lib/domain/format.js';

	type Props = {
		/** Null before the start: the clock stands at 0:00, without colour. */
		since: number | null;
		/** With it the clock stands: what was measured, over. */
		until?: number | null;
		kind: 'set' | 'rest';
		size?: 'sm' | 'md' | 'lg';
		/** In the colour of the text around it, for a coloured ground. */
		plain?: boolean;
		/** How long it should take: said in words, and drawn as a thin line. */
		ofMs?: number;
		now?: () => number;
	};

	let {
		since,
		until = null,
		kind,
		size = 'md',
		plain = false,
		ofMs,
		now = Date.now
	}: Props = $props();

	let at = $state<number>();
	const elapsed = $derived(since === null ? 0 : (until ?? at ?? now()) - since);
	const done = $derived(ofMs !== undefined && elapsed >= ofMs);
	const label = $derived(kind === 'set' ? 'Set' : done ? 'Pauză gata' : 'Pauză');

	const redraw = () => {
		at = now();
	};

	$effect(() => {
		if (since === null || until !== null) return;
		redraw();
		const timer = setInterval(redraw, 250);
		return () => clearInterval(timer);
	});
</script>

<svelte:document onvisibilitychange={redraw} />

<!-- `timer` is silent by itself: screen readers don't hear every second. -->
<div
	role="timer"
	aria-label={label}
	class={[
		'flex items-center',
		size === 'sm' ? 'gap-2' : 'flex-col',
		!plain &&
			(since === null
				? 'text-muted-foreground'
				: until !== null
					? 'text-foreground'
					: kind === 'set'
						? 'text-primary'
						: 'text-rest')
	]}
>
	<span class={['flex items-center gap-1.5 font-medium', size === 'lg' ? 'text-lg' : 'text-base']}>
		{label}
		{#if ofMs !== undefined}
			<span class={done ? 'text-foreground' : 'text-muted-foreground'}>
				din {formatClock(ofMs)}
			</span>
			{#if done}<Check class="size-5 text-foreground" aria-hidden="true" />{/if}
		{/if}
	</span>
	<span
		data-slot="clock-time"
		class={[
			'font-semibold tabular-nums',
			{
				sm: 'text-lg',
				md: 'text-clock',
				lg: 'text-clock-lg tracking-tight'
			}[size]
		]}
	>
		{formatClock(elapsed)}
	</span>
	{#if size === 'lg'}
		<!-- Its place is kept, so that nothing below moves. -->
		<span aria-hidden="true" class="mt-2 h-1 w-48 overflow-hidden rounded-full">
			{#if ofMs !== undefined}
				<span class="block size-full bg-secondary">
					<span
						class="block size-full origin-left bg-current"
						style:transform={`scaleX(${Math.min(1, Math.max(0, elapsed / ofMs))})`}
					></span>
				</span>
			{/if}
		</span>
	{/if}
</div>
