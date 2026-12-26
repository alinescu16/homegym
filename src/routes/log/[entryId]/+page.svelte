<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Info from '@lucide/svelte/icons/info';
	import { now } from '#lib/client/clock.js';
	import { Logging } from '#lib/client/logging.svelte.js';
	import { keepAwake } from '#lib/client/wake.js';
	import EntryReview from '#lib/components/app/log/EntryReview.svelte';
	import FinishDrawer from '#lib/components/app/log/FinishDrawer.svelte';
	import InstructionsDrawer from '#lib/components/app/log/InstructionsDrawer.svelte';
	import LogPanel from '#lib/components/app/log/LogPanel.svelte';
	import OtherSet from '#lib/components/app/log/OtherSet.svelte';
	import SetDrawer from '#lib/components/app/log/SetDrawer.svelte';
	import StaleSet from '#lib/components/app/log/StaleSet.svelte';
	import WaitingLine from '#lib/components/app/WaitingLine.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { dayOf } from '#lib/domain/day.js';
	import type { PageProps, Snapshot } from './$types';

	let { data, params }: PageProps = $props();

	/** Today has a clock, and tomorrow can't be written. */
	const pastDay = $derived(data.day && data.day < dayOf(now(), data.tz) ? data.day : null);
	const logging = new Logging(() => ({ id: params.entryId, data: data.log, day: pastDay }));

	export const snapshot: Snapshot<Logging['reviewSnapshot']> = {
		capture: () => logging.reviewSnapshot,
		restore: (kept) => (logging.reviewSnapshot = kept)
	};

	let instructionsOpen = $state(false);
	let setDrawer = $state<{ show: (id: string) => void }>();

	const kind = $derived(logging.state.kind);
	const awake = $derived(kind === 'running' || kind === 'resting');
	$effect(() => {
		if (awake) return keepAwake();
	});

	/** Else the main button says it. */
	const canFinish = $derived(
		!(logging.enough && ['ready', 'resting', 'stopped'].includes(kind)) &&
			logging.entry !== null &&
			logging.entry.sets.length > 0 &&
			!['ended', 'review', 'stale'].includes(kind)
	);
</script>

<svelte:head>
	<title>{logging.name} · HomeGym</title>
</svelte:head>

<header class="-mt-2 -ml-3 flex min-h-13 items-center gap-1">
	<Button href={logging.backTo} variant="ghost" size="icon" aria-label="Înapoi">
		<ArrowLeft aria-hidden="true" />
	</Button>
	<div class={['min-w-0 flex-1', !canFinish && 'grid items-center *:[grid-area:1/1]']}>
		<div>
			<h1 lang="en" class="font-semibold">
				{#if logging.exercise}
					<button
						type="button"
						class={[
							'flex max-w-full items-center gap-2 rounded-sm text-left',
							logging.plan
								? 'relative min-h-7 after:absolute after:inset-x-0 after:-inset-y-2'
								: 'min-h-11'
						]}
						aria-haspopup="dialog"
						onclick={() => (instructionsOpen = true)}
					>
						<span class="min-w-0 leading-5 wrap-break-word">{logging.name}</span>
						<Info class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
					</button>
				{:else}
					<span class="leading-5 wrap-break-word">{logging.name}</span>
				{/if}
			</h1>
			{#if logging.plan}
				<p class="text-xs text-muted-foreground">
					Exercițiul {logging.plan.position} din {logging.plan.total}
				</p>
			{/if}
		</div>
		{#if !canFinish}
			<!-- As tall as the name is beside the button, so that nothing moves when that comes. -->
			<div aria-hidden="true" class="invisible flex items-center gap-1">
				<div class="min-w-0 flex-1 font-semibold">
					<p
						data-name={logging.name}
						class={[
							'leading-5 wrap-break-word after:content-[attr(data-name)]',
							logging.exercise && 'pr-7'
						]}
					></p>
					{#if logging.plan}<p class="h-4"></p>{/if}
				</div>
				{@render finish()}
			</div>
		{/if}
	</div>
	{#if canFinish}{@render finish()}{/if}
</header>

{#snippet finish()}
	<Button variant="secondary" class="px-3 text-sm" onclick={() => logging.finish()}>
		Gata exercițiul
	</Button>
{/snippet}

{#if kind === 'stale'}
	<WaitingLine inline />
	<StaleSet {logging} />
{:else if kind === 'review'}
	<WaitingLine inline />
	<EntryReview {logging} onpick={(id: string) => setDrawer?.show(id)} />
{:else}
	<LogPanel {logging} onpick={(id: string) => setDrawer?.show(id)} />
{/if}

<SetDrawer bind:this={setDrawer} {logging} />
<FinishDrawer {logging} />
<OtherSet {logging} />

{#if logging.exercise}
	<InstructionsDrawer
		bind:open={instructionsOpen}
		exercise={logging.exercise}
		media={data.log.media}
	/>
{/if}
