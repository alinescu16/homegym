<script lang="ts">
	import { tick } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { afterNavigate, goto } from '$app/navigation';
	import { logHref } from '#lib/client/start.js';
	import LineChart from '#lib/components/app/LineChart.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import { pointDay, pointValue, type ChartUnit } from '#lib/domain/chart.js';
	import type { LogType } from '#lib/domain/exercise.js';
	import { formatDateIn } from '#lib/domain/format.js';
	import { RANGES } from '#lib/domain/progress.js';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	const YEAR = '365';
	const ALL = 'tot';
	const RANGE_OPTIONS = RANGES.map((range) => ({
		value: String(range),
		label: range === ALL ? 'Tot' : String(range) === YEAR ? '1 an' : `${range} zile`
	}));
	const MEASURE_OPTIONS = [
		{ value: 'best', label: 'Cel mai greu' },
		{ value: 'total', label: 'Total ridicat' }
	];
	const KINDS: Record<LogType, { title: string; unit: ChartUnit }> = {
		weight_reps: { title: 'Cel mai greu set', unit: 'kg' },
		reps: { title: 'Cele mai multe repetări', unit: 'reps' },
		time: { title: 'Cel mai lung', unit: 'time' },
		weight_time: { title: 'Cel mai lung', unit: 'time' },
		walk: { title: 'Minute pe săptămână', unit: 'minutes' }
	};
	const PAGE = 50;

	const unit = $derived(KINDS[data.logType].unit);
	const title = $derived(data.measure === 'total' ? 'Total ridicat' : KINDS[data.logType].title);
	const points = $derived(data.points);

	/** What to offer when the range has nothing. */
	const wider = $derived(String(data.range) === YEAR ? ALL : YEAR);

	/** Changed at once; the line follows with the data. */
	let range = $derived(String(data.range));
	let measure = $derived<string>(data.measure);

	function show(next: { range?: string; measure?: string }) {
		range = next.range ?? range;
		measure = next.measure ?? measure;
		const query = new URLSearchParams({
			...(range === '90' ? {} : { zile: range }),
			...(measure === 'total' ? { masura: measure } : {})
		}).toString();
		void goto(`/progres/${params.exerciseId}${query && `?${query}`}`, {
			replace: true,
			reset: false
		});
	}

	let backInHistory = $state(false);
	afterNavigate(({ from, to, type }) => {
		if (from?.route.id === to?.route.id) return;
		backInHistory = from?.route.id === '/progres' && type !== 'popstate';
	});

	let shown = $state(PAGE);
	let list = $state<HTMLElement>();
	async function showMore() {
		const next = shown;
		shown += PAGE;
		await tick();
		list?.querySelectorAll('a')[next]?.focus();
	}
</script>

<svelte:head>
	<title>{data.name} · Progres · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<SubpageHeader title={data.name} titleLang="en" back="/progres" {backInHistory} />

	{#if data.entries.length === 0}
		<p class="text-lg">Încă nicio înregistrare.</p>
		<Button variant="outline" class="self-start" href={`/exercitii/${params.exerciseId}`}>
			Vezi exercițiul
		</Button>
	{:else}
		<section aria-labelledby="grafic" class="flex flex-col gap-4">
			<h2 id="grafic" class="font-semibold">{title}</h2>
			{#if points.length > 1}
				<LineChart label={title} {points} {unit} from={data.from} to={data.today} />
			{:else if points.length === 1}
				<p class="flex flex-col">
					<span class="text-xl font-semibold">{pointValue(points[0], unit)}</span>
					<span class="text-sm text-muted-foreground">
						{pointDay(points[0], unit, data.today)}
					</span>
				</p>
			{:else}
				<p>
					{#if data.range === ALL}
						Încă nimic de arătat pe grafic.
					{:else if String(data.range) === YEAR}
						Nimic în ultimul an.
					{:else}
						Nimic în ultimele {data.range} de zile.
					{/if}
				</p>
				{#if data.range !== ALL}
					<Button variant="outline" class="self-start" onclick={() => show({ range: wider })}>
						{wider === ALL ? 'Vezi tot' : 'Vezi 1 an'}
					</Button>
				{/if}
			{/if}
			{#if data.leftOut}
				<p class="text-sm text-muted-foreground">
					Graficul nu include zilele notate {data.barCounted ? 'fără' : 'cu'} bară.
				</p>
			{/if}
			<div class="flex flex-col gap-3 md:grid md:grid-cols-2">
				<SegmentedControl
					label="Perioada"
					labelHidden
					options={RANGE_OPTIONS}
					value={range}
					onchange={(next: string) => show({ range: next })}
				/>
				{#if data.logType === 'weight_reps'}
					<SegmentedControl
						label="Ce arată graficul"
						labelHidden
						options={MEASURE_OPTIONS}
						value={measure}
						onchange={(next: string) => show({ measure: next })}
					/>
				{/if}
			</div>
		</section>

		<section aria-labelledby="toate" class="flex flex-col gap-3 border-t pt-6">
			<h2 id="toate" class="font-semibold">Toate dățile</h2>
			<ul bind:this={list} class="-my-2 divide-y">
				{#each data.entries.slice(0, shown) as { id, day, text, hasNote } (id)}
					<li>
						<a
							href={logHref({ id, exerciseId: params.exerciseId })}
							class="flex min-h-14 items-center gap-3 rounded-sm py-2 -outline-offset-2 hover:bg-muted/50 active:bg-muted"
						>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-sm text-muted-foreground">{formatDateIn(day, data.today)}</span>
								<span>{text || 'primul set e pornit'}</span>
								{#if hasNote}
									<Badge variant="secondary" class="mt-1">Notă</Badge>
								{/if}
							</span>
							<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
						</a>
					</li>
				{/each}
			</ul>
			{#if data.entries.length > shown}
				<Button variant="outline" onclick={() => void showMore()}>
					Arată încă {Math.min(PAGE, data.entries.length - shown)}
				</Button>
			{/if}
		</section>
	{/if}
</div>
