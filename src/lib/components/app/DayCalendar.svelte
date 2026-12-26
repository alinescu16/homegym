<script lang="ts">
	import { onMount } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';
	import { endsOpen, speedOf, wayOf, type Move } from '#lib/client/pull.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { weekOf } from '#lib/domain/day.js';
	import { monthOf } from '#lib/domain/day-choice.js';
	import { dayName, daySummary, type DaySummary } from '#lib/domain/day-summary.js';
	import { countText, formatDate } from '#lib/domain/format.js';
	import type { EntryWithSets } from '#lib/domain/log.js';
	import HistoryCalendar from './HistoryCalendar.svelte';

	type Props = {
		/** Of the month and of the week that are shown, at least. */
		entries: EntryWithSets[];
		/** `YYYY-MM` */
		month: string;
		/** The first month there is. */
		firstMonth: string;
		today: string;
		/** The one that is chosen. */
		day: string;
		onmonth: (month: string) => void;
		onday: (day: string) => void;
	};

	let { entries, month, firstMonth, today, day, onmonth, onday }: Props = $props();

	const days = $derived(
		Object.fromEntries(
			[...Map.groupBy(entries, (entry) => entry.day)].map(([day, own]) => [
				day,
				daySummary(day, own)
			])
		)
	);
	const week = $derived(weekOf(day).map((day) => days[day] ?? daySummary(day, [])));
	const active = $derived(week.filter(({ kind }) => kind !== 'empty').length);
	const isThisWeek = $derived(weekOf(today).includes(day));

	const letter = new Intl.DateTimeFormat('ro', { timeZone: 'UTC', weekday: 'narrow' });
	const letterOf = (day: string) => letter.format(new Date(`${day}T00:00:00Z`));

	/** The month comes after the page is there: it is behind the week, for its height. */
	let hasMonth = $state(false);
	onMount(() => {
		hasMonth = true;
	});

	let root = $state<HTMLElement>();
	let weekHeight = $state(0);
	let monthHeight = $state(0);
	let isOpen = $state(false);
	let isHeld = $state(false);
	/** 0 is the week, 1 the whole month. */
	const pulled = new Tween(0, { duration: 220, easing: cubicOut });
	const progress = $derived(pulled.current);
	const isMoving = $derived(isHeld || pulled.current !== pulled.target);
	const height = $derived(weekHeight + (monthHeight - weekHeight) * progress);

	let weekLayer = $state<HTMLElement>();
	let monthLayer = $state<HTMLElement>();
	/** From the place of the chosen day in the month to that in the week: they meet when it closes. */
	let shift = $state(0);
	function measure() {
		const middle = (layer: HTMLElement, day: Element) => {
			const { top, height } = day.getBoundingClientRect();
			return top + height / 2 - layer.getBoundingClientRect().top;
		};
		const inWeek = weekLayer!.querySelector('[data-day-circle][data-chosen]');
		const inMonth = monthLayer?.querySelector(`button[data-value="${day}"]`);
		shift = inWeek && inMonth ? middle(weekLayer!, inWeek) - middle(monthLayer!, inMonth) : 0;
	}

	async function settle(open: boolean) {
		if (!isMoving) measure();
		isOpen = open;
		await pulled.set(open ? 1 : 0, prefersReducedMotion.current ? { duration: 0 } : {});
		// The next time it opens at the chosen day again.
		if (!isOpen && !isHeld && month !== monthOf(day)) onmonth(monthOf(day));
	}

	let start: { x: number; y: number; progress: number } | undefined;
	let moves: Move[] = [];
	let wasPulled = false;

	function onpointerdown(event: PointerEvent) {
		if (!event.isPrimary || event.button !== 0) return;
		wasPulled = false;
		start = { x: event.clientX, y: event.clientY, progress: 0 };
	}

	function onpointermove(event: PointerEvent) {
		if (!start || !event.isPrimary) return;
		const { clientX: x, clientY: y, timeStamp: time } = event;
		if (!isHeld) {
			const way = wayOf(x - start.x, y - start.y);
			if (way === 'other') start = undefined;
			if (way !== 'vertical' || !monthHeight) return;
			root!.setPointerCapture(event.pointerId);
			if (!isMoving) measure();
			// From here, so that nothing jumps.
			start = { x, y, progress: pulled.current };
			moves = [];
			isHeld = true;
			wasPulled = true;
		}
		moves.push({ at: y, time });
		const way = Math.max(1, monthHeight - weekHeight);
		const next = start.progress + (y - start.y) / way;
		void pulled.set(Math.min(1, Math.max(0, next)), { duration: 0 });
	}

	function onpointerup(event: PointerEvent) {
		if (!event.isPrimary) return;
		start = undefined;
		if (!isHeld) return;
		isHeld = false;
		const speed = event.type === 'pointercancel' ? 0 : speedOf(moves, event.timeStamp);
		void settle(endsOpen(isOpen, pulled.current, speed));
	}

	/** The click at the end of a pull belongs to no day and no button. */
	function onclickcapture(event: MouseEvent) {
		if (!wasPulled || event.detail === 0) return;
		wasPulled = false;
		event.preventDefault();
		event.stopPropagation();
	}
</script>

<!-- `touch-pan-x`: up and down, the finger pulls the calendar and not the page. The bar does the same by keys. -->
<section
	bind:this={root}
	data-own-drag
	aria-label="Calendar"
	class="touch-pan-x touch-pinch-zoom select-none"
	{onpointerdown}
	{onpointermove}
	{onpointerup}
	onpointercancel={onpointerup}
	{onclickcapture}
>
	<div
		data-days
		data-moving={isMoving ? '' : undefined}
		class={['relative', (isMoving || progress < 1) && 'overflow-clip']}
		style:height={isMoving ? `${height}px` : undefined}
	>
		<div
			bind:this={weekLayer}
			bind:clientHeight={weekHeight}
			inert={progress > 0}
			class={[
				(isMoving || progress > 0) && 'absolute inset-x-0 top-0',
				progress === 1 && 'invisible'
			]}
			style:opacity={progress > 0 ? Math.max(0, 1 - progress * 5) : undefined}
		>
			{@render strip()}
		</div>
		{#if hasMonth}
			<div
				bind:this={monthLayer}
				bind:clientHeight={monthHeight}
				inert={progress === 0}
				class={[
					(isMoving || progress < 1) && 'absolute inset-x-0 top-0',
					progress === 0 && 'invisible'
				]}
				style:opacity={progress < 1 ? Math.min(1, progress * 5) : undefined}
				style:transform={progress < 1 ? `translateY(${shift * (1 - progress)}px)` : undefined}
			>
				<HistoryCalendar {month} {firstMonth} {days} {today} {day} {onmonth} {onday} />
			</div>
		{/if}
	</div>

	<div class="relative">
		<button
			type="button"
			aria-expanded={isOpen}
			aria-label={isOpen ? 'Arată doar săptămâna' : 'Arată toată luna'}
			class="flex h-11 w-full cursor-grab items-center justify-center rounded-sm -outline-offset-2 active:cursor-grabbing"
			onclick={() => void settle(!isOpen)}
		>
			<span aria-hidden="true" class="h-1 w-9 rounded-full bg-input"></span>
		</button>
		{#if day !== today}
			<Button
				variant="ghost"
				class="absolute top-0 right-0 -mr-3 px-3 text-sm"
				aria-label="Înapoi la azi"
				onclick={() => onday(today)}
			>
				Azi
			</Button>
		{/if}
	</div>
</section>

{#snippet strip()}
	<p class="sr-only">
		{isThisWeek ? 'Săptămâna asta' : `Săptămâna din ${formatDate(week[0].day)}`}:
		{countText(active, 'zi activă', 'zile active')} din 7
	</p>
	<ol aria-label="Săptămâna" class="flex">
		{#each week as summary (summary.day)}
			<li class="relative flex-1">
				<!-- Over the button and not in it: the name of a button has all that it shows. -->
				<span
					aria-hidden="true"
					class={[
						'pointer-events-none absolute inset-x-0 top-1 text-center text-xs',
						summary.day === today ? 'font-semibold' : 'text-muted-foreground'
					]}
				>
					{letterOf(summary.day)}
				</span>
				{#if summary.day > today}
					<span class="flex justify-center pt-6 pb-1 text-muted-foreground">
						{@render mark(summary)}
					</span>
				{:else}
					<button
						type="button"
						data-kind={summary.kind}
						aria-label={dayName(summary)}
						aria-current={summary.day === today ? 'date' : undefined}
						aria-pressed={summary.day === day}
						class="group flex w-full cursor-pointer justify-center rounded-sm pt-6 pb-1 -outline-offset-2"
						onclick={() => onday(summary.day)}
					>
						{@render mark(summary)}
					</button>
				{/if}
			</li>
		{/each}
	</ol>
{/snippet}

<!-- The same signs as in the month: a white circle is today, a ring the chosen day. -->
{#snippet mark({ day: own, kind }: DaySummary)}
	<span
		data-day-circle
		data-chosen={own === day ? '' : undefined}
		class={[
			'relative flex size-9 items-center justify-center rounded-full text-sm group-hover:bg-muted',
			kind === 'active' && 'bg-day-active group-hover:bg-day-active',
			kind === 'full' && 'bg-day-full group-hover:bg-day-full',
			own === day && 'ring-2 ring-primary ring-offset-2 ring-offset-background'
		]}
	>
		<span
			class={[
				'flex size-7 items-center justify-center rounded-full',
				own === today && 'bg-foreground font-semibold text-background'
			]}
		>
			{Number(own.slice(8))}
		</span>
		{#if kind === 'full'}
			<span
				data-dot
				class={['absolute size-1 rounded-full bg-current', own === today ? 'bottom-0' : 'bottom-1']}
			></span>
		{/if}
	</span>
{/snippet}
