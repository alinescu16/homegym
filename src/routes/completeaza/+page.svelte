<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		acceptAdvice,
		acceptItem,
		askAdvice,
		cancelAdvice,
		dismissItem,
		oneAtATime
	} from '#lib/client/advice.js';
	import { log } from '#lib/client/log.svelte.js';
	import { startItem } from '#lib/client/start.js';
	import { refresh } from '#lib/client/sync.js';
	import AdviceCard from '#lib/components/app/AdviceCard.svelte';
	import ClaudeButton from '#lib/components/app/ClaudeButton.svelte';
	import RoundButton from '#lib/components/app/RoundButton.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import { ADVICE_MINUTES, adviceWarnings } from '#lib/domain/advice.js';
	import { itemProgress, newPlan, type PlanInput } from '#lib/domain/plan.js';
	import { checkPlan } from '#lib/domain/plan-check.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const TIMES = ADVICE_MINUTES.map((each) => ({ value: String(each), label: String(each) }));
	let minutes = $state('20');

	/** The answer after which another one is asked for. */
	let pastId = $state<string | null>(null);
	const advice = $derived(data.advice?.id === pastId ? null : data.advice);
	const open = $derived(advice?.items.some(({ status }) => status === 'open') ?? false);
	const accepted = $derived(advice?.items.some(({ status }) => status === 'accepted') ?? false);

	const entries = $derived(
		log.view([...data.entries, data.open]).filter(({ day }) => day === data.today)
	);
	const library = $derived(new Map(data.library.map((exercise) => [exercise.id, exercise])));
	const warnings = $derived.by(() => {
		if (!advice) return [];
		const { items, minutes } = advice;
		const check = (plan: PlanInput) => checkPlan(plan, { ...data, entries, library });
		const plan = data.plan ?? newPlan(data.today);
		// Its time is that of the question, which is only about what it adds.
		const alone = { ...plan, items: [], minutes };
		return [
			...adviceWarnings({ ...plan, minutes: null }, items, check),
			...adviceWarnings(alone, items, check).filter(({ id }) => id === 'too_long')
		];
	});

	let card = $state<{ show: () => void }>();
	const once = oneAtATime();

	const propose = () =>
		once(async () => {
			if (!(await askAdvice({ kind: 'complete', minutes: Number(minutes) }))) return;
			await refresh();
			card?.show();
		});

	const cancel = () =>
		once(async () => {
			await cancelAdvice(advice!.id);
			await refresh();
			card?.show();
		});

	const answer = (send: typeof acceptItem | typeof dismissItem, itemId: string) =>
		once(async () => {
			await send(itemId);
			await refresh();
		});

	const acceptAll = () =>
		once(async () => {
			const stored = await acceptAdvice(advice!.id);
			if (!stored) return;
			const added = stored.plan.items.filter(({ id }) => stored.added.includes(id));
			const first = added.find((item) => !itemProgress(item, entries).done);
			await (first ? startItem(first) : goto('/plan'));
		});
</script>

<svelte:head>
	<title>Sugestii · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<SubpageHeader title="Sugestii" back="/" />

	{#if advice}
		<AdviceCard
			bind:this={card}
			{advice}
			{warnings}
			exercises={data.library}
			barCounted={data.barCounted}
			oncancel={() => void cancel()}
			onaccept={(id: string) => void answer(acceptItem, id)}
			ondismiss={(id: string) => void answer(dismissItem, id)}
		/>
		{#if advice.status !== 'pending'}
			<ClaudeButton onclick={() => (pastId = advice.id)} text="Cere altă propunere" />
		{/if}
	{:else}
		<SegmentedControl label="Câte minute ai?" options={TIMES} bind:value={minutes} />
		<ClaudeButton onask={() => void propose()} text="Propune exerciții" />
	{/if}
</div>

{#if open}
	<RoundButton label="Acceptă tot și începe" onstart={() => void acceptAll()} />
{:else if accepted}
	<div
		data-shell="start"
		class="fixed right-0 bottom-(--start-bottom) left-(--tabs-width) z-1 flex h-(--start-height) items-center bg-background pr-[calc(env(safe-area-inset-right)+1rem)] pl-[calc(env(safe-area-inset-left)+1rem)]"
	>
		<Button size="lg" class="mx-auto w-full max-w-lg" href="/plan">Vezi planul</Button>
	</div>
{/if}
