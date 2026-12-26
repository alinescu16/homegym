<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Play from '@lucide/svelte/icons/play';
	import type { Session } from '#lib/client/session.svelte.js';
	import { startItem } from '#lib/client/start.js';
	import CardMedia from '#lib/components/app/CardMedia.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import NumberStepper from '#lib/components/ui/NumberStepper.svelte';
	import type { Option } from '#lib/components/ui/types.js';
	import Wheel from '#lib/components/ui/Wheel.svelte';
	import { targetOptions, type PlanItem } from '#lib/domain/plan.js';
	import type { CheckedItem } from '#lib/domain/plan-check.js';
	import { isOneEnd, platesText, weightOptions } from '#lib/domain/plates.js';

	/** Shows `session.opened`. */
	let { session }: { session: Session } = $props();

	/** What the wheel shows for an item without a weight. */
	const NONE: Option = { value: 'none', label: '—' };

	/** One that is gone stays drawn while the drawer closes. */
	let last = $state.raw<CheckedItem>();
	const item = $derived(session.opened ?? last);
	/** What its button says; null once all its sets are done. */
	const start = $derived.by(() => {
		if (!item || item.logged >= item.sets) return null;
		return item.logged > 0 || session.underWay?.id === item.id ? 'Continuă' : 'Începe';
	});
	const logType = $derived(item?.exercise.logType ?? 'reps');
	const weights = $derived(
		logType === 'weight_reps' || logType === 'weight_time'
			? item
				? session.weights(item)
				: []
			: []
	);
	const ends = $derived(item ? targetOptions(logType, [item.targetLow, item.targetHigh]) : []);
	const plates = $derived(
		platesText(weights.find(({ weightG }) => weightG === item?.weightG)?.perEnd ?? [])
	);
	const grams = $derived([
		...(item?.weightG === null ? [NONE] : []),
		...weightOptions(weights, {
			barCounted: item ? session.barCounted(item) : true,
			keepG: item?.weightG ?? null
		})
	]);

	$effect.pre(() => {
		if (session.opened) last = session.opened;
		else session.isDrawerOpen = false;
	});

	const onchange = (changes: Partial<PlanItem>) =>
		void session.change((items) =>
			items.map((one) => (one.id === item?.id ? { ...one, ...changes } : one))
		);
</script>

<Drawer bind:open={session.isDrawerOpen} title={item?.exercise.name ?? ''}>
	{#if item}
		<div class="flex flex-col gap-4">
			<a
				href={`/exercitii/${item.exerciseId}`}
				class="flex min-h-14 items-center gap-3 overflow-hidden rounded-lg border bg-card pr-3 -outline-offset-2 hover:bg-muted/50 active:bg-muted"
			>
				{#if item.exercise.image}
					<span class="w-24 shrink-0">
						<CardMedia image={item.exercise.image} video={item.exercise.video} />
					</span>
				{/if}
				<span class={['flex-1 font-medium', !item.exercise.image && 'pl-4']}>Cum se face</span>
				<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
			</a>
			<NumberStepper
				label="Seturi"
				min={1}
				max={10}
				value={item.sets}
				onchange={(sets: number | null) => sets !== null && onchange({ sets })}
			/>
			<!-- Turning a wheel must not pull the sheet down. -->
			<div data-drawer-no-drag class="flex flex-col gap-3">
				<div class="mx-auto grid w-full max-w-lg grid-cols-2 gap-x-1">
					<Wheel
						label="De la"
						rows={3}
						options={ends}
						value={String(item.targetLow)}
						onchange={(value: string) =>
							onchange({
								targetLow: Number(value),
								targetHigh: Math.max(Number(value), item.targetHigh)
							})}
					/>
					<Wheel
						label="Până la"
						rows={3}
						options={ends}
						value={String(item.targetHigh)}
						onchange={(value: string) =>
							onchange({
								targetLow: Math.min(Number(value), item.targetLow),
								targetHigh: Number(value)
							})}
					/>
				</div>
				{#if weights.length}
					<div>
						<Wheel
							label="Greutate"
							rows={3}
							options={grams}
							value={item.weightG === null ? NONE.value : String(item.weightG)}
							onchange={(value: string) =>
								value !== NONE.value && onchange({ weightG: Number(value) })}
						/>
						<p class="min-h-5 text-center text-sm text-muted-foreground">
							{#if plates}
								{isOneEnd(item.exercise.load) ? 'Discuri' : 'Pe fiecare parte'}: {plates}
							{/if}
						</p>
					</div>
				{/if}
			</div>
		</div>
	{/if}
	{#snippet footer()}
		{#if item && start}
			<Button variant="secondary" class="basis-full" onclick={() => void startItem(item)}>
				<Play class="fill-current" aria-hidden="true" />
				{start}
			</Button>
		{/if}
		<Button variant="destructive" onclick={() => item && session.remove(item.id)}>
			Scoate din plan
		</Button>
	{/snippet}
</Drawer>
