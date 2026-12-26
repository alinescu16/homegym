<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Play from '@lucide/svelte/icons/play';
	import { afterNavigate } from '$app/navigation';
	import { Editable } from '#lib/client/editable.svelte.js';
	import { now } from '#lib/client/clock.js';
	import { log } from '#lib/client/log.svelte.js';
	import { save } from '#lib/client/save.js';
	import { logHref, startExercise } from '#lib/client/start.js';
	import ExerciseInstructions from '#lib/components/app/ExerciseInstructions.svelte';
	import ExerciseMedia from '#lib/components/app/ExerciseMedia.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import Menu from '#lib/components/ui/Menu.svelte';
	import { showUndo } from '#lib/components/ui/toasts.js';
	import type { Option } from '#lib/components/ui/types.js';
	import Wheel from '#lib/components/ui/Wheel.svelte';
	import { dayOf } from '#lib/domain/day.js';
	import { missingText } from '#lib/domain/equipment.js';
	import { MUSCLE_LABELS, REST_LIMITS_S, targetText, type Muscle } from '#lib/domain/exercise.js';
	import { formatClock } from '#lib/domain/format.js';
	import { lastTimeText } from '#lib/domain/log-text.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const REST_STEP_S = 15;
	const REST_OPTIONS: Option[] = [];
	for (let s = REST_LIMITS_S.min; s <= REST_LIMITS_S.max; s += REST_STEP_S) {
		REST_OPTIONS.push({ value: String(s), label: formatClock(s * 1000) });
	}

	const exercise = $derived(data.exercise);
	const textLang = $derived(exercise.textLang === 'en' ? 'en' : undefined);
	const prefs = new Editable(() => ({
		hidden: data.exercise.hidden,
		restS: data.exercise.restS
	}));

	const LAST = 3;
	const today = $derived(dayOf(now(), data.tz));
	/** Newest first, without one whose first set still runs. */
	const results = $derived(
		log
			.view([...data.last, data.open])
			.filter(
				({ exerciseId, sets }) =>
					exerciseId === exercise.id &&
					sets.some((set) => set.startedAt === null || set.stoppedAt !== null)
			)
			.slice(-LAST)
			.reverse()
	);

	/** The pages that lead here: the list, with the filters it was left with, and the session. */
	const LEAD_HERE = ['/exercitii', '/plan', '/'];
	let back = $state('/exercitii');
	let backInHistory = $state(false);
	afterNavigate((navigation) => {
		const { from, type } = navigation;
		const isLeft = LEAD_HERE.includes(from?.route.id ?? '');
		if (isLeft) back = from!.url.pathname + from!.url.search;
		// After a step back in the history nobody knows what comes before this page.
		backInHistory = isLeft && (type !== 'popstate' || navigation.delta > 0);
	});

	let restOpen = $state(false);
	let restChoice = $state('');

	const muscles = (list: Muscle[]) => list.map((muscle) => MUSCLE_LABELS[muscle]).join(', ');

	function setHidden(id: string, hidden: boolean) {
		const request = ['PATCH', `/api/exercises/${id}/prefs`, { hidden }] as const;
		// "Anulează" may come after the page has moved on to another exercise.
		if (id === exercise.id) void prefs.change({ ...prefs.current, hidden }, ...request);
		else void save(...request);
	}

	function hide() {
		const { id } = exercise;
		setHidden(id, true);
		showUndo({
			message: 'Exercițiul e ascuns.',
			onundo: () => setHidden(id, false),
			onexpire: () => {}
		});
	}

	function openRest() {
		restChoice = String(prefs.current.restS);
		restOpen = true;
	}

	function setRest(restS: number) {
		restOpen = false;
		if (restS === prefs.current.restS) return;
		void prefs.change({ ...prefs.current, restS }, 'PATCH', `/api/exercises/${exercise.id}/prefs`, {
			restS: restS === exercise.defaultRestS ? null : restS
		});
	}

	function select(action: string) {
		if (action === 'rest') openRest();
		else if (action === 'hide') hide();
		else setHidden(exercise.id, false);
	}
</script>

<svelte:head>
	<title>{exercise.name} · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-4">
	<SubpageHeader title={exercise.name} titleLang="en" {back} {backInHistory}>
		{#snippet actions()}
			<Menu
				label="Mai multe"
				items={[
					{ value: 'rest', label: 'Pauza între seturi' },
					prefs.current.hidden
						? { value: 'show', label: 'Arată din nou' }
						: { value: 'hide', label: 'Ascunde exercițiul' }
				]}
				onselect={select}
			/>
		{/snippet}
	</SubpageHeader>

	<div class={['grid gap-6', data.media && 'items-start md:grid-cols-[3fr_2fr]']}>
		{#if data.media}
			<ExerciseMedia name={exercise.name} media={data.media} />
		{/if}

		<div class="flex min-w-0 flex-col gap-6">
			<div class="flex flex-col gap-3">
				<div class="flex flex-col gap-1 text-muted-foreground">
					<p>
						Principal: <span class="text-foreground">{muscles(exercise.mainMuscles)}</span>
					</p>
					{#if exercise.helpMuscles.length}
						<p>Ajută: {muscles(exercise.helpMuscles)}</p>
					{/if}
				</div>
				<div>
					<p class="text-lg font-semibold">{targetText(exercise)}</p>
					<p class="text-rest">Pauză {formatClock(prefs.current.restS * 1000)}</p>
				</div>
				{#if exercise.missing.length || prefs.current.hidden}
					<div class="flex flex-wrap gap-2">
						{#if prefs.current.hidden}<Badge variant="secondary">Ascuns</Badge>{/if}
						{#if exercise.missing.length}
							<Badge variant="outline" class="h-auto whitespace-normal">
								{missingText(exercise.missing)}
							</Badge>
						{/if}
					</div>
				{/if}
			</div>

			{#if results.length}
				<section aria-labelledby="ultimele">
					<h2 id="ultimele" class="font-semibold">Ultimele dăți</h2>
					<ul class="divide-y">
						{#each results as entry (entry.id)}
							<li>
								<a
									href={logHref(entry)}
									class="flex min-h-12 items-center gap-3 rounded-sm py-2 -outline-offset-2 hover:bg-muted/50 active:bg-muted"
								>
									<span class="min-w-0 flex-1">{lastTimeText(entry, today)}</span>
									<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
								</a>
							</li>
						{/each}
					</ul>
					<Button variant="outline" class="mt-2" href={`/progres/${exercise.id}`}>
						Vezi progresul
					</Button>
				</section>
			{/if}

			<ExerciseInstructions {exercise} />
			{@render variant('Mai ușor', exercise.easier, exercise.easierId)}
			{@render variant('Mai greu', exercise.harder, exercise.harderId)}
		</div>
	</div>
</div>

{#if exercise.missing.length === 0}
	<div
		data-shell="start"
		class="fixed right-0 bottom-(--start-bottom) left-(--tabs-width) flex h-(--start-height) items-center bg-background pr-[calc(env(safe-area-inset-right)+1rem)] pl-[calc(env(safe-area-inset-left)+1rem)]"
	>
		<Button
			size="lg"
			class="mx-auto w-full max-w-lg"
			onclick={() => void startExercise(exercise.id)}
		>
			<Play class="fill-current" aria-hidden="true" /> Începe
		</Button>
	</div>
{/if}

{#snippet variant(title: string, text: string, id: string | null)}
	<section class="flex flex-col gap-2">
		<h2 class="font-semibold">{title}</h2>
		{#if id}
			<!-- As high as a finger needs, without moving the text away from its heading. -->
			<a
				href={`/exercitii/${id}`}
				lang="en"
				class="-my-2.5 flex min-h-11 w-fit items-center underline decoration-muted-foreground underline-offset-4"
			>
				{text}
			</a>
			{#if data.hiddenIds.includes(id)}<Badge variant="secondary">Ascuns</Badge>{/if}
		{:else}
			<p lang={textLang} class="text-pretty">{text}</p>
		{/if}
	</section>
{/snippet}

<Drawer bind:open={restOpen} title="Pauza între seturi">
	<!-- Turning the wheel must not pull the sheet down. -->
	<div data-drawer-no-drag>
		<Wheel label="Minute și secunde" options={REST_OPTIONS} bind:value={restChoice} />
	</div>
	{#snippet footer()}
		{#if prefs.current.restS !== exercise.defaultRestS}
			<Button variant="secondary" onclick={() => setRest(exercise.defaultRestS)}>
				Revino la {formatClock(exercise.defaultRestS * 1000)}
			</Button>
		{/if}
		<Button onclick={() => setRest(Number(restChoice))}>Salvează</Button>
	{/snippet}
</Drawer>
