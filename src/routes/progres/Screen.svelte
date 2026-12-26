<script lang="ts">
	import { getScreen } from '#lib/client/screen.svelte.js';
	import type { Snippet } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { ChosenDay } from '#lib/client/chosen-day.svelte.js';
	import { log } from '#lib/client/log.svelte.js';
	import { dayHref } from '#lib/client/start.js';
	import DayCalendar from '#lib/components/app/DayCalendar.svelte';
	import DayHeader from '#lib/components/app/DayHeader.svelte';
	import MuscleBody from '#lib/components/app/MuscleBody.svelte';
	import MuscleBars from '#lib/components/app/MuscleBars.svelte';
	import RoundButton from '#lib/components/app/RoundButton.svelte';
	import WeekNumbers from '#lib/components/app/WeekNumbers.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { weekOf } from '#lib/domain/day.js';
	import { daySummary, muscleSets } from '#lib/domain/day-summary.js';
	import { countText, formatDate, shortDay } from '#lib/domain/format.js';
	import { bestText } from '#lib/domain/records.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const screen = getScreen();

	const chosen = new ChosenDay(() => data);
	const { today, day } = $derived(chosen);
	const entries = $derived(
		log.view([...data.entries, data.open]).filter(({ sets }) => sets.length > 0)
	);
	const done = $derived(entries.filter((entry) => entry.day === day));
	const worked = $derived(muscleSets(done, (id) => data.exercises[id]?.main ?? []));
	const total = $derived(daySummary(day, done));
</script>

<svelte:head>
	{#if screen.isShown}<title>Progres · HomeGym</title>{/if}
</svelte:head>

<div class="flex flex-col gap-6">
	<DayHeader title="Progres" {day} />
	<DayCalendar
		{entries}
		month={chosen.month}
		firstMonth={data.firstMonth}
		{today}
		{day}
		onmonth={chosen.show}
		onday={chosen.pick}
	/>

	<section aria-labelledby="corp" class="flex min-w-0 flex-col gap-2">
		<h2 id="corp" class="font-semibold">Mușchi lucrați</h2>
		{#if worked.length === 0}<p role="status">Nimic lucrat în această zi.</p>{/if}
		{#if done.length}
			<a
				href={dayHref(day, data.tz)}
				class="-my-1 flex min-h-11 items-center gap-1 self-start rounded-sm"
			>
				Vezi exercițiile: {countText(total.sets, 'set', 'seturi')}
				<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
			</a>
		{/if}
		<MuscleBody muscles={worked} />
	</section>

	{#if data.firstDay === null}
		<Empty.Root>
			<Empty.Header>
				<Empty.Title>Aici apar cifrele după primele seturi.</Empty.Title>
			</Empty.Header>
		</Empty.Root>
	{:else}
		{@render section('saptamana', 'Săptămâna asta', 'până azi', week)}
		{@render section('muschi', 'Mușchi', 'ultimele 7 zile', muscles)}
		{#if data.top.length}
			{@render section('exercitii', 'Exerciții', 'ultimele 90 de zile', exercises)}
		{/if}
	{/if}
</div>

{#if screen.isShown}
	<RoundButton
		href={day === today ? '/adauga' : `/adauga?zi=${day}`}
		label={`Adaugă un exercițiu făcut, ${formatDate(day)}`}
	/>
{/if}

{#snippet section(id: string, title: string, note: string | null, content: Snippet)}
	<section aria-labelledby={id} class="flex min-w-0 flex-col gap-3 border-t pt-6">
		<div class="flex items-baseline justify-between gap-3">
			<h2 {id} class="font-semibold">{title}</h2>
			{#if note}<p class="text-sm text-muted-foreground">{note}</p>{/if}
		</div>
		{@render content()}
	</section>
{/snippet}

{#snippet week()}
	<WeekNumbers
		now={data.week.now}
		before={data.firstDay! < weekOf(today)[0] ? data.week.before : null}
	/>
{/snippet}

{#snippet muscles()}
	<MuscleBars muscles={data.muscles} aim={data.aim} />
{/snippet}

{#snippet exercises()}
	<ul class="-my-2 md:grid md:grid-cols-2 md:gap-x-8">
		{#each data.top as { exerciseId, name, entries, lastDay, record } (exerciseId)}
			<li class="border-b last:border-b-0">
				<a
					href={`/progres/${exerciseId}`}
					class="flex min-h-14 items-center gap-3 rounded-sm py-2 -outline-offset-2 hover:bg-muted/50 active:bg-muted"
				>
					<span class="flex min-w-0 flex-1 flex-col">
						<span lang="en" class="font-medium wrap-break-word">{name}</span>
						{#if record}
							<span>Record: {bestText(record.logType, record.best, record.barCounted)}</span>
						{/if}
						<span class="text-sm text-muted-foreground">
							{entries === 1
								? `o dată, ${shortDay(lastDay, today)}`
								: `${countText(entries, 'dată', 'ori')}, ultima dată ${shortDay(lastDay, today)}`}
						</span>
					</span>
					<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</a>
			</li>
		{/each}
	</ul>
{/snippet}
