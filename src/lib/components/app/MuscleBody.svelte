<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { asset } from '$app/paths';
	import type { BodyView, Mark } from '#lib/client/body-view.js';
	import { balance, INTENSITIES, intensityColor, spread } from '#lib/domain/body.js';
	import { MUSCLE_LABELS, type Muscle } from '#lib/domain/exercise.js';
	import { countText } from '#lib/domain/format.js';

	type Props = { muscles: { muscle: Muscle; sets: number }[] };
	let { muscles }: Props = $props();

	const GAP = 34;
	/** A little from the side, so that it looks like a body and not like a drawing. */
	const ASIDE = 0.35;

	let canvas = $state<HTMLCanvasElement>();
	let width = $state(0);
	let height = $state(0);
	let view = $state.raw<BodyView>();
	let failed = $state(false);
	let angle = $state(ASIDE);
	let marks = $state.raw<Mark[]>([]);
	let sideOf = new Map<string, boolean>();
	let animation = 0;

	/** The pelvic floor lies inside: the model, seen from outside, doesn't show it. */
	const outer = $derived(muscles.filter(({ muscle }) => muscle !== 'pelvic'));
	const setsOf = $derived(new Map(outer.map(({ muscle, sets }) => [muscle, sets])));
	const sides = $derived(
		[true, false].flatMap((left) =>
			spread(
				marks.filter(({ isLeft }) => isLeft === left),
				GAP,
				height
			)
		)
	);

	onMount(() => {
		let gone = false;
		import('#lib/client/body-view.js')
			.then(({ createBody }) => createBody(canvas!, asset('body.bin')))
			.then((made) => {
				if (gone) return made.destroy();
				view = made;
				angle = facing(made);
			})
			.catch(() => (failed = true));
		return () => {
			gone = true;
			cancelAnimationFrame(animation);
			view?.destroy();
		};
	});

	/** The front, unless most of today's work is on the back. */
	function facing(made: BodyView) {
		const forward = outer.reduce(
			(sum, { muscle, sets }) => sum + sets * Math.cos(made.bestAngle(muscle)),
			0
		);
		return forward >= 0 ? ASIDE : Math.PI + ASIDE;
	}

	$effect(() => view?.paint(Object.fromEntries(outer.map(({ muscle, sets }) => [muscle, intensityColor(sets)])))); // prettier-ignore
	$effect(() => {
		if (!view || !width || !height) return;
		view.resize(width, height);
	});
	$effect(() => {
		if (!view || !width || !height) return;
		view.turn(angle);
		const seen = view.marks(outer.map(({ muscle }) => muscle));
		const chosen = balance(seen, sideOf);
		sideOf = new Map(chosen.map(({ muscle, isLeft }) => [muscle, isLeft]));
		marks = chosen;
	});

	/** Another day keeps the side that is seen, unless nothing of it shows from there. */
	const names = $derived(outer.map(({ muscle }) => muscle).join());
	$effect(() => {
		if (!view || !names) return;
		untrack(() => {
			const seen = view!.marks(outer.map(({ muscle }) => muscle));
			if (seen.length === 0) turnTo(view!.bestAngle(outer[0].muscle) + 0.0001);
		});
	});

	function turnTo(target: number) {
		cancelAnimationFrame(animation);
		const from = angle;
		// The short way round.
		const way = Math.atan2(Math.sin(target - from), Math.cos(target - from));
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
			angle = from + way;
			return;
		}
		const start = performance.now();
		const step = (time: number) => {
			const t = Math.min(1, Math.max(0, (time - start) / 450));
			angle = from + way * (1 - (1 - t) ** 3);
			if (t < 1) animation = requestAnimationFrame(step);
		};
		animation = requestAnimationFrame(step);
	}

	let last = { x: 0, time: 0, speed: 0 };
	let held = $state(false);

	function onpointerdown(event: PointerEvent) {
		if (event.button !== 0) return;
		cancelAnimationFrame(animation);
		canvas!.setPointerCapture(event.pointerId);
		held = true;
		last = { x: event.clientX, time: event.timeStamp, speed: 0 };
	}

	function onpointermove(event: PointerEvent) {
		if (!held) return;
		const by = ((event.clientX - last.x) / Math.max(width, 240)) * 2 * Math.PI;
		const time = Math.max(1, event.timeStamp - last.time);
		last = { x: event.clientX, time: event.timeStamp, speed: by / time };
		angle += by;
	}

	function onpointerup(event: PointerEvent) {
		if (!held) return;
		held = false;
		if (event.type === 'pointercancel' || event.timeStamp - last.time > 60) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let { speed } = last;
		let before = performance.now();
		const coast = (time: number) => {
			const passed = Math.max(0, time - before);
			before = time;
			angle += speed * passed;
			speed *= Math.exp(-passed / 220);
			if (Math.abs(speed) > 0.0002) animation = requestAnimationFrame(coast);
		};
		animation = requestAnimationFrame(coast);
	}

	function onkeydown(event: KeyboardEvent) {
		const by = { ArrowLeft: -Math.PI / 12, ArrowRight: Math.PI / 12 }[event.key];
		if (by === undefined) return;
		event.preventDefault();
		cancelAnimationFrame(animation);
		angle += by;
	}

	const degrees = $derived(((Math.round((angle * 180) / Math.PI) % 360) + 360) % 360);
</script>

{#if !failed}
	<div
		data-body
		data-own-drag
		class="relative mx-auto h-104 w-full max-w-md md:h-128"
		bind:clientWidth={width}
		bind:clientHeight={height}
	>
		<!-- Dragging sideways turns the body; up and down the page still scrolls. -->
		<canvas
			bind:this={canvas}
			class="absolute inset-0 size-full cursor-grab touch-pan-y rounded-lg active:cursor-grabbing"
			role="slider"
			tabindex="0"
			aria-label="Rotește corpul"
			aria-valuemin={0}
			aria-valuemax={359}
			aria-valuenow={degrees}
			aria-valuetext={`${degrees} de grade`}
			{onpointerdown}
			{onpointermove}
			{onpointerup}
			onpointercancel={onpointerup}
			{onkeydown}
		></canvas>
		<div aria-hidden="true" class="pointer-events-none absolute inset-0">
			<svg class="absolute inset-0 size-full">
				{#each sides as { muscle, x, y, top, isLeft } (muscle)}
					<polyline
						points={`${isLeft ? 84 : width - 84},${top} ${isLeft ? 96 : width - 96},${top} ${x},${y}`}
						class="fill-none stroke-foreground/60"
					/>
					<circle cx={x} cy={y} r="3" class="fill-foreground stroke-background" />
				{/each}
			</svg>
			{#each sides as { muscle, top, isLeft } (muscle)}
				<p
					class={[
						'absolute flex w-20 -translate-y-1/2 flex-col text-xs leading-tight',
						isLeft ? 'left-0 items-end text-right' : 'right-0 items-start'
					]}
					style:top={`${top}px`}
				>
					<span class="text-balance">{MUSCLE_LABELS[muscle]}</span>
					<span class="font-semibold">{setsOf.get(muscle)}</span>
				</p>
			{/each}
		</div>
	</div>
{/if}

{#if muscles.length}
	<ul class="flex flex-wrap gap-2 text-sm">
		{#each muscles as { muscle, sets } (muscle)}
			<li>
				<button
					type="button"
					class="flex min-h-11 items-center gap-2 rounded-full border px-3 active:bg-muted"
					disabled={!view || muscle === 'pelvic'}
					onclick={() => view && turnTo(view.bestAngle(muscle) + 0.0001)}
				>
					<span
						aria-hidden="true"
						class="size-3 rounded-full"
						style:background-color={intensityColor(sets)}
					></span>
					{MUSCLE_LABELS[muscle]}
					<span class="font-semibold">
						<span aria-hidden="true">{sets}</span>
						<span class="sr-only">{countText(sets, 'set', 'seturi')}</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
{/if}

{#if !failed && outer.length < muscles.length}
	<p class="text-sm text-muted-foreground">Planșeul pelvin e în interior și nu se vede pe model.</p>
{/if}

{#if !failed}
	<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
		<span>Seturi:</span>
		{#each INTENSITIES as { label, color } (label)}
			<span class="flex items-center gap-1.5">
				<span aria-hidden="true" class="size-2.5 rounded-full" style:background-color={color}
				></span>{label}
			</span>
		{/each}
	</div>
	<p class="text-[0.6875rem] leading-snug text-muted-foreground">
		Model 3D: human-muscle-rig © 2026 Robin Neubauer, CC BY 4.0, modificat, adaptat din BodyParts3D
		© DBCLS, CC BY 4.0
	</p>
{/if}
