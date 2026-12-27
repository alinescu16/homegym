<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import {
		acceptAdvice,
		acceptItem,
		askAdvice,
		cancelAdvice,
		dismissItem,
		oneAtATime
	} from '#lib/client/advice.js';
	import { Editable } from '#lib/client/editable.svelte.js';
	import { GrowthWarning } from '#lib/client/growth.svelte.js';
	import { log } from '#lib/client/log.svelte.js';
	import { Reorder } from '#lib/client/reorder.svelte.js';
	import { save } from '#lib/client/save.js';
	import { Session } from '#lib/client/session.svelte.js';
	import { startItem } from '#lib/client/start.js';
	import { refresh } from '#lib/client/sync.js';
	import AdviceCard from '#lib/components/app/AdviceCard.svelte';
	import ClaudeButton from '#lib/components/app/ClaudeButton.svelte';
	import ModelCredit from '#lib/components/app/ModelCredit.svelte';
	import NameDialog from '#lib/components/app/plan/NameDialog.svelte';
	import PlanItemDrawer from '#lib/components/app/plan/PlanItemDrawer.svelte';
	import PlanItemRow from '#lib/components/app/plan/PlanItemRow.svelte';
	import RoundButton from '#lib/components/app/RoundButton.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import WarningList from '#lib/components/app/WarningList.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Menu from '#lib/components/ui/Menu.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import { showToast, showUndo } from '#lib/components/ui/toasts.js';
	import { adviceWarnings, withoutHidden } from '#lib/domain/advice.js';
	import { weekOf } from '#lib/domain/day.js';
	import {
		copyItems,
		itemToContinue,
		MAX_ITEMS,
		MINUTES,
		type PlanInput
	} from '#lib/domain/plan.js';
	import { checkPlan } from '#lib/domain/plan-check.js';
	import type { Load } from '#lib/domain/plates.js';
	import { planMinutes, type Warning } from '#lib/domain/rules.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const HIDDEN_KEY = 'homegym.hiddenAdvice';
	const ENOUGH_TO_REVIEW = 2;
	const NO_LIMIT = 'none';
	const TIMES = [
		...MINUTES.map((minutes) => ({ value: String(minutes), label: String(minutes) })),
		{ value: NO_LIMIT, label: 'Fără limită' }
	];

	const session = new Session(
		() => data,
		() => entries
	);
	const { editor } = session;
	const { plan, items, library, next, begun } = $derived(session);
	const entries = $derived(
		log.view([...data.entries, data.open]).filter(({ day }) => day === data.today)
	);
	const weightsG = $derived(
		Object.fromEntries(
			Object.entries(data.weights).map(([load, list]) => [load, list.map(({ weightG }) => weightG)])
		) as Record<Load, number[]>
	);
	const growth = new GrowthWarning(() => warnings, { canFollow: true });
	const check = (plan: PlanInput) =>
		checkPlan(plan, {
			today: data.today,
			entries,
			rules: {
				...data.rules,
				quietWeek: growth.dismissed ? weekOf(data.today)[0] : data.rules.quietWeek
			},
			library,
			weights: weightsG
		});
	const warnings: Warning[] = $derived(check(plan));
	const general = $derived(warnings.filter(({ exerciseIds }) => exerciseIds.length !== 1));

	const placeText = (position: number) => (position === 1 ? 'primul' : `al ${position}-lea`);
	/** Which place it got, for those who can't see it move. */
	let moved = $state('');
	const reorder = new Reorder((id, by) => {
		session.move(id, by);
		const index = session.items.findIndex((item) => item.id === id);
		if (index === -1) return;
		moved = `${session.items[index].exercise.name} e acum ${placeText(index + 1)} din ${session.items.length}.`;
	});

	/** Changes at once, for what is hidden from a proposal. */
	const exercises = new Editable(() => data.library);
	const hidden = $derived(
		new Set(exercises.current.flatMap(({ id, hidden }) => (hidden ? id : [])))
	);

	let card = $state<{ show: () => void }>();
	/** Undefined on the laptop, which doesn't know what this device put away. */
	let hiddenId = $state<string | null>();
	onMount(() => (hiddenId = localStorage.getItem(HIDDEN_KEY)));
	const advice = $derived.by(() => {
		const { advice } = data;
		if (!advice || hiddenId === undefined || advice.id === hiddenId) return null;
		const { kind, status } = advice;
		const items = withoutHidden(advice.items, (id) => hidden.has(id));
		const isReview = kind === 'review';
		// Old: the plan it is about was emptied, or nothing taken from it is there any more. Undone,
		// both are back. Also as stored: an answer is known a moment before its exercise is here.
		const planned = new Set(
			[...plan.items, ...(data.plan?.items ?? [])].map((one) => one.exerciseId)
		);
		const taken = items.filter(({ status }) => status === 'accepted');
		const isOld = isReview
			? planned.size === 0
			: taken.length > 0 && !taken.some(({ exerciseId }) => planned.has(exerciseId));
		if (isOld && status !== 'pending') return null;
		// A session is over once each exercise has its answer: the plan shows it.
		const isOver = advice.items.length > 0 && items.every(({ status }) => status !== 'open');
		return !isReview && isOver ? null : { ...advice, items };
	});
	const isSession = $derived(advice?.kind === 'session');
	/** A whole session waits for its answer; then nothing else on the page is amber. */
	const proposed = $derived(isSession && advice!.items.some(({ status }) => status === 'open'));
	/** Until there is enough for an opinion, which only Claude gives; beside one too. */
	const canPlan = $derived(
		plan.items.length < (data.useClaude ? ENOUGH_TO_REVIEW : MAX_ITEMS) &&
			(advice === null
				? data.advice === null || hiddenId !== undefined
				: !isSession && advice.status !== 'pending')
	);
	const canAsk = $derived(
		data.useClaude &&
			hiddenId !== undefined &&
			plan.items.length >= ENOUGH_TO_REVIEW &&
			advice === null
	);
	const adviceNotes = $derived(
		advice?.source === 'claude' ? adviceWarnings(plan, advice.items, check) : warnings
	);
	const once = oneAtATime();

	/** Claude reads the plan of the laptop, so what was just changed has to be there first. */
	const ask = (kind: 'review' | 'session') =>
		once(async () => {
			await editor.accept(async () => {
				await askAdvice({ kind });
				return null;
			});
			await refresh();
			card?.show();
		});

	const cancel = () =>
		once(async () => {
			await cancelAdvice(advice!.id);
			await refresh();
			card?.show();
		});

	const accept = (itemId: string) =>
		once(() => editor.accept(async () => (await acceptItem(itemId))?.plan ?? null));

	function setHidden(id: string, hidden: boolean) {
		const next = exercises.current.map((one) => (one.id === id ? { ...one, hidden } : one));
		void exercises.change(next, 'PATCH', `/api/exercises/${id}/prefs`, { hidden });
	}

	function hideExercise(id: string) {
		setHidden(id, true);
		showUndo({
			message: 'Exercițiul e ascuns.',
			onundo: () => setHidden(id, false),
			onexpire: () => {}
		});
	}

	const acceptAll = () =>
		once(async () => {
			const { id } = advice!;
			if (!(await editor.accept(async () => (await acceptAdvice(id))?.plan ?? null))) return;
			const first = itemToContinue(editor.plan.items, entries);
			if (first) await startItem(first);
		});

	function hideAdvice() {
		const { id, items } = advice!;
		hiddenId = id;
		localStorage.setItem(HIDDEN_KEY, id);
		for (const item of items) if (item.status === 'open') void dismissItem(item.id);
	}

	let naming = $state(false);

	async function saveFavourite(name: string) {
		const items = copyItems(plan.items, () => crypto.randomUUID(), {});
		const body = { day: null, name, minutes: plan.minutes, items };
		if (await save('PUT', `/api/plans/${crypto.randomUUID()}`, body)) {
			showToast('Am salvat planul.');
		}
	}
</script>

<svelte:head>
	<title>Sesiunea de azi · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<SubpageHeader title="Sesiunea de azi" back="/">
		{#snippet actions()}
			{#if items.length}
				<Menu
					label="Mai multe"
					items={[
						{ value: 'save', label: 'Salvează ca favorită' },
						...(data.favourites ? [{ value: 'open', label: 'Vezi favoritele' }] : []),
						{ value: 'clear', label: 'Șterge sesiunea' }
					]}
					onselect={(value: string) => {
						if (value === 'save') naming = true;
						else if (value === 'clear') session.clear();
						else void goto('/plan/favorite');
					}}
				/>
			{/if}
		{/snippet}
	</SubpageHeader>

	<div class="flex flex-col gap-2">
		<SegmentedControl
			label="Câte minute ai?"
			options={TIMES}
			value={plan.minutes === null ? NO_LIMIT : String(plan.minutes)}
			onchange={(value: string) =>
				void editor.change((plan) => ({
					...plan,
					minutes: value === NO_LIMIT ? null : Number(value)
				}))}
		/>
		{#if items.length}
			<p class="text-sm text-muted-foreground">Durează cam {planMinutes(items)} min</p>
		{/if}
	</div>

	{#if canPlan}
		<ClaudeButton
			onclick={() => void ask('session')}
			text={data.useClaude ? 'Sugestii AI' : 'Sugestii'}
		/>
	{/if}

	{#if advice}
		<AdviceCard
			bind:this={card}
			{advice}
			warnings={adviceNotes}
			exercises={data.library}
			barCounted={data.barCounted}
			oncancel={() => void cancel()}
			onaccept={(id: string) => void accept(id)}
			ondismiss={(id: string) => void dismissItem(id)}
			onhideexercise={hideExercise}
			onhide={hideAdvice}
		/>
		{#if isSession && advice.status !== 'pending' && items.length < MAX_ITEMS}
			<ClaudeButton onclick={() => void ask('session')} text="Cere altă propunere" />
		{/if}
	{/if}

	{#if items.length}
		<p id="cum-se-muta" hidden>Săgeata sus sau jos îl mută.</p>
		<ul aria-label="Exerciții" class="divide-y" {@attach reorder.attach}>
			{#each items as item, index (item.id)}
				<PlanItemRow
					{session}
					{item}
					{index}
					{reorder}
					warnings={warnings.filter(
						({ exerciseIds: [id, ...others] }) => id === item.exerciseId && others.length === 0
					)}
					ondismiss={{ too_fast: growth.dismiss }}
				/>
			{/each}
		</ul>
		<p role="status" class="sr-only">{moved}</p>
		<WarningList warnings={general} ondismiss={{ too_fast: growth.dismiss }} />
		{#if !next}
			<p class="text-lg">Ai făcut tot planul.</p>
		{/if}
	{/if}

	{#if items.some(({ exercise }) => exercise.image)}
		<p class="text-xs text-muted-foreground"><ModelCredit /></p>
	{/if}
	{#if canAsk}
		<ClaudeButton onclick={() => void ask('review')} text="Cere părerea lui Claude" />
	{/if}
	{#if items.length === 0 && data.favourites}
		<Button variant="outline" href="/plan/favorite">Din favorite</Button>
	{/if}
</div>

{#if proposed}
	<RoundButton label="Acceptă tot și începe" onstart={() => void acceptAll()} />
{:else}
	{#if next}
		<RoundButton
			above
			label={begun ? 'Continuă sesiunea' : 'Începe sesiunea'}
			onstart={() => void startItem(next)}
		/>
	{/if}
	{#if items.length < MAX_ITEMS}
		<RoundButton href="/plan/adauga" label="Adaugă exerciții" />
	{/if}
{/if}

<NameDialog
	bind:open={naming}
	title="Salvează ca favorită"
	onsave={(name: string) => void saveFavourite(name)}
/>

<PlanItemDrawer {session} />
