<script lang="ts">
	import { getScreen } from '#lib/client/screen.svelte.js';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Play from '@lucide/svelte/icons/play';
	import { now } from '#lib/client/clock.js';
	import { ChosenDay } from '#lib/client/chosen-day.svelte.js';
	import { GrowthWarning } from '#lib/client/growth.svelte.js';
	import { log } from '#lib/client/log.svelte.js';
	import { openClock } from '#lib/client/logging.svelte.js';
	import { Session } from '#lib/client/session.svelte.js';
	import { logHref, startExercise } from '#lib/client/start.js';
	import ClaudeButton from '#lib/components/app/ClaudeButton.svelte';
	import DayCalendar from '#lib/components/app/DayCalendar.svelte';
	import RoundButton from '#lib/components/app/RoundButton.svelte';
	import DayHeader from '#lib/components/app/DayHeader.svelte';
	import EntryList from '#lib/components/app/EntryList.svelte';
	import MuscleBody from '#lib/components/app/MuscleBody.svelte';
	import PlanItemDrawer from '#lib/components/app/plan/PlanItemDrawer.svelte';
	import PlanCard from '#lib/components/app/PlanCard.svelte';
	import WarningList from '#lib/components/app/WarningList.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Clock from '#lib/components/ui/Clock.svelte';
	import { weekOf } from '#lib/domain/day.js';
	import { muscleSets } from '#lib/domain/day-summary.js';
	import { formatDay } from '#lib/domain/format.js';
	import { checkRules, dayCounts, type DayCounts, type Warning } from '#lib/domain/rules.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const screen = getScreen();

	const RECENT = 4;

	const chosen = new ChosenDay(() => data);
	const { today, day: shown } = $derived(chosen);
	const isToday = $derived(shown === today);
	const entries = $derived(
		log.view([...data.entries, data.open]).filter(({ sets }) => sets.length > 0)
	);
	const done = $derived(entries.filter(({ day }) => day === shown));
	const title = $derived(formatDay(shown, today));
	const muscles = $derived(muscleSets(done, (id) => data.exercises[id]?.main ?? []));

	/** The entries know the days since `since` better: they follow what this device changes. */
	const days = $derived.by((): DayCounts[] => {
		const { since, rules } = data;
		const own = [...new Set(entries.map(({ day }) => day))].filter((day) => day >= since);
		return [
			...rules.before.filter(({ day }) => day < since),
			...own.map((day) => ({ day, counts: dayCounts(entries.filter((one) => one.day === day)) }))
		];
	});
	const growth = new GrowthWarning(() => warnings, { canFollow: false });
	const warnings: Warning[] = $derived(
		checkRules({
			today,
			days,
			firstDay: data.rules.firstDay,
			limits: data.rules.limits,
			quietWeek: growth.dismissed ? weekOf(today)[0] : data.rules.quietWeek,
			musclesOf: (id) => data.exercises[id]
		})
	);

	const session = new Session(
		() => data.session,
		() => entriesOfToday
	);
	const entriesOfToday = $derived(
		log.view([...data.entries, data.open]).filter(({ day }) => day === today)
	);
	/** One without exercises is no plan yet, and yesterday's is over. */
	const hasSession = $derived(session.plan.day === today && session.items.length > 0);
	const open = $derived(log.open);
	const clock = $derived(openClock());
	const recent = $derived(
		data.recent.filter(({ exerciseId }) => exerciseId !== open?.exerciseId).slice(0, RECENT)
	);
</script>

<svelte:head>
	{#if screen.isShown}<title>{title} · HomeGym</title>{/if}
</svelte:head>

<div class="flex flex-col gap-6">
	<DayHeader {title} day={shown} />

	<DayCalendar
		{entries}
		month={chosen.month}
		firstMonth={data.firstMonth}
		{today}
		day={shown}
		onmonth={chosen.show}
		onday={chosen.pick}
	/>

	<div class="grid gap-8 md:grid-cols-2 md:items-start">
		{#if isToday}{@render actions()}{:else}{@render past()}{/if}

		{#if muscles.length || (isToday && done.length)}
			<div class="flex flex-col gap-8">
				{#if isToday}
					<section aria-labelledby="facut">
						<h2 id="facut" class="font-semibold">Făcut azi</h2>
						<EntryList entries={done} day={today} />
					</section>
				{/if}
				{#if muscles.length}
					<section aria-labelledby="muschi-azi" class="flex flex-col gap-2">
						<h2 id="muschi-azi" class="font-semibold">Mușchi lucrați</h2>
						<MuscleBody {muscles} />
						{#if isToday}
							<WarningList {warnings} ondismiss={{ too_fast: growth.dismiss }} />
						{/if}
					</section>
				{/if}
			</div>
		{/if}
	</div>
</div>

{#if !screen.isShown}
	<!-- The round button belongs to the screen that is shown. -->
{:else if isToday}
	<PlanItemDrawer {session} />
	<RoundButton href="/adauga" label="Adaugă exercițiu" />
{:else}
	<RoundButton href="/adauga?zi={shown}" label="Adaugă la această zi" />
{/if}

{#snippet actions()}
	<div class="flex flex-col gap-6">
		{#if done.length === 0}
			<p class="text-lg text-balance">Încă nimic azi. Și trei seturi contează.</p>
		{/if}

		<div class="flex flex-col gap-3">
			{#if open}
				<Button size="lg" href={logHref(open)} class="h-auto min-h-14 w-full py-2">
					<Play class="fill-current" aria-hidden="true" />
					<span
						class={[
							'min-w-0 text-base/5 whitespace-normal',
							clock ? 'line-clamp-3 flex-1 text-left' : 'line-clamp-2'
						]}
					>
						Continuă: <span lang="en">
							{data.exercises[open.exerciseId]?.name ?? open.exerciseName}
						</span>
					</span>
					{#if clock}<Clock {...clock} size="sm" plain {now} />{/if}
				</Button>
			{/if}
			<div class="flex flex-wrap gap-3">
				<ClaudeButton href="/completeaza" text="Sugestii" label="Sugestii pentru azi" />
				{#if !hasSession}
					<Button
						variant="secondary"
						href="/plan"
						class="grow border-input text-muted-foreground md:max-w-75"
					>
						Planifică o sesiune
					</Button>
				{/if}
			</div>
			{#if hasSession}<PlanCard {session} credit={muscles.length === 0} />{/if}
		</div>

		{#if recent.length}
			<section aria-labelledby="recente">
				<h2 id="recente" class="font-semibold">Recente</h2>
				<ul class="divide-y">
					{#each recent as { exerciseId, name } (exerciseId)}
						<li>
							<button
								type="button"
								class="flex min-h-12 w-full items-center gap-3 rounded-sm py-2 text-left -outline-offset-2 hover:bg-muted/50 active:bg-muted"
								onclick={() => void startExercise(exerciseId)}
							>
								<span lang="en" class="min-w-0 flex-1 wrap-break-word">{name}</span>
								<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
							</button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>
{/snippet}

{#snippet past()}
	{#if done.length}
		<section aria-label="Făcut în această zi" class="min-w-0">
			<EntryList entries={done} day={shown} />
		</section>
	{:else}
		<div class="flex flex-col gap-1">
			<p class="text-lg">Nimic în această zi.</p>
			<p class="text-muted-foreground">Apasă + ca să adaugi un exercițiu.</p>
		</div>
	{/if}
{/snippet}
