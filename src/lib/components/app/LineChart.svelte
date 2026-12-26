<script lang="ts">
	import {
		axisTicks,
		chartSummary,
		pointDay,
		pointText,
		pointValue,
		tickText,
		type ChartUnit
	} from '#lib/domain/chart.js';
	import { shortDate } from '#lib/domain/format.js';
	import type { ChartPoint } from '#lib/domain/progress.js';

	type Props = {
		/** What the line is; it names the slider. */
		label: string;
		/** At least two, oldest first. */
		points: ChartPoint[];
		unit: ChartUnit;
		/** The days at the two ends. */
		from: string;
		to: string;
	};

	let { label, points, unit, from, to }: Props = $props();

	const HEIGHT = 220;
	const TOP = 10;
	const BOTTOM = 28;
	/** Half of the chosen point with its ring, which would be cut at the edge. */
	const RIGHT = 8;
	const TICK_PX = 7.5;
	/** With more, the dots would hide the line. */
	const MOST_DOTS = 12;
	/** A finger that goes this far sideways moves along the line; up and down scrolls the page. */
	const DRAG_PX = 6;

	/** Until it is measured, that of the narrowest phone. */
	let width = $state(328);
	let plot: HTMLElement;

	/** By its day, so that it stays chosen when the data is read again. */
	let chosenDay = $state<string | null>(null);
	const index = $derived.by(() => {
		const found = points.findIndex(({ day }) => day === chosenDay);
		return found === -1 ? points.length - 1 : found;
	});
	const chosen = $derived(points[index]);

	const ticks = $derived.by(() => {
		const values = points.map(({ value }) => value);
		return axisTicks(Math.min(...values), Math.max(...values), unit);
	});
	const left = $derived(
		Math.ceil(Math.max(...ticks.map((tick) => tickText(tick, unit).length)) * TICK_PX) + 8
	);
	const daysOf = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
	const x = $derived.by(() => {
		const [start, end] = [daysOf(from), daysOf(to)];
		// The first point keeps clear of the axis.
		const [low, high] = [left + RIGHT, width - RIGHT];
		return (day: string) => low + ((daysOf(day) - start) / (end - start || 1)) * (high - low);
	});
	const y = $derived.by(() => {
		const [low, high] = [ticks[0], ticks.at(-1)!];
		return (value: number) =>
			HEIGHT - BOTTOM - ((value - low) / (high - low)) * (HEIGHT - BOTTOM - TOP);
	});
	const line = $derived(
		points.map(({ day, value }) => `${x(day).toFixed(1)},${y(value).toFixed(1)}`).join(' ')
	);

	function choose(next: number) {
		chosenDay = points[Math.max(0, Math.min(points.length - 1, next))].day;
	}

	function chooseAt(clientX: number) {
		const at = clientX - plot.getBoundingClientRect().left;
		const distance = (n: number) => Math.abs(x(points[n].day) - at);
		choose(points.reduce((best, _, n) => (distance(n) < distance(best) ? n : best), 0));
	}

	let pressed: { x: number; y: number } | null = null;

	function follow({ pointerType, clientX, clientY }: PointerEvent) {
		if (pointerType !== 'mouse') {
			if (!pressed) return;
			const [dx, dy] = [Math.abs(clientX - pressed.x), Math.abs(clientY - pressed.y)];
			if (dx < DRAG_PX || dx < dy) return;
		}
		chooseAt(clientX);
	}

	function press(event: KeyboardEvent) {
		const next: Record<string, number> = {
			ArrowLeft: index - 1,
			ArrowDown: index - 1,
			ArrowRight: index + 1,
			ArrowUp: index + 1,
			Home: 0,
			End: points.length - 1
		};
		if (!(event.key in next)) return;
		event.preventDefault();
		choose(next[event.key]);
	}
</script>

<div class="flex flex-col gap-3">
	<!-- The slider says the same. -->
	<p aria-hidden="true">
		<span class="text-lg font-semibold">{pointValue(chosen, unit)}</span>
		<span class="text-sm text-muted-foreground">{pointDay(chosen, unit, to)}</span>
	</p>
	<div
		bind:this={plot}
		data-own-drag
		bind:clientWidth={width}
		role="slider"
		tabindex="0"
		aria-label={label}
		aria-orientation="horizontal"
		aria-valuemin={1}
		aria-valuemax={points.length}
		aria-valuenow={index + 1}
		aria-valuetext={pointText(chosen, unit, to)}
		class="w-full cursor-pointer touch-pan-y rounded-sm select-none"
		style:height="{HEIGHT}px"
		onkeydown={press}
		onclick={({ clientX }) => chooseAt(clientX)}
		onpointerdown={({ clientX, clientY }) => (pressed = { x: clientX, y: clientY })}
		onpointermove={follow}
		onpointerup={() => (pressed = null)}
		onpointercancel={() => (pressed = null)}
	>
		<svg aria-hidden="true" {width} height={HEIGHT} class="block fill-muted-foreground text-xs">
			{#each ticks as tick (tick)}
				<line
					x1={left}
					x2={width}
					y1={y(tick)}
					y2={y(tick)}
					class="stroke-border"
					shape-rendering="crispEdges"
				/>
				<text x={left - 8} y={y(tick)} dy="0.35em" text-anchor="end">{tickText(tick, unit)}</text>
			{/each}
			<text x={left} y={HEIGHT - 6}>{shortDate(from, to)}</text>
			<text x={width} y={HEIGHT - 6} text-anchor="end">{shortDate(to, from)}</text>
			<line
				data-chosen-line
				x1={x(chosen.day)}
				x2={x(chosen.day)}
				y1={TOP}
				y2={HEIGHT - BOTTOM}
				class="stroke-input"
			/>
			<polyline
				points={line}
				class="fill-none stroke-foreground stroke-2"
				stroke-linejoin="round"
				stroke-linecap="round"
			/>
			{#if points.length <= MOST_DOTS}
				{#each points as { day, value } (day)}
					<circle data-dot cx={x(day)} cy={y(value)} r="4" class="fill-foreground" />
				{/each}
			{/if}
			<circle
				data-chosen
				cx={x(chosen.day)}
				cy={y(chosen.value)}
				r="6"
				class="fill-foreground stroke-background stroke-2"
			/>
		</svg>
	</div>
	<p class="sr-only">{chartSummary(points, unit)}</p>
</div>
