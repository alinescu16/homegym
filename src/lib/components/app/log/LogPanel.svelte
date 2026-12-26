<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Play from '@lucide/svelte/icons/play';
	import Square from '@lucide/svelte/icons/square';
	import { page } from '$app/state';
	import { now } from '#lib/client/clock.js';
	import type { Logging } from '#lib/client/logging.svelte.js';
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import WaitingLine from '#lib/components/app/WaitingLine.svelte';
	import WarningList from '#lib/components/app/WarningList.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Clock from '#lib/components/ui/Clock.svelte';
	import { dayOf, timeOf } from '#lib/domain/day.js';
	import { countText } from '#lib/domain/format.js';
	import type { Pace } from '#lib/domain/log.js';
	import { lastTimeText } from '#lib/domain/log-text.js';
	import { FAILURE } from '#lib/domain/logging.js';
	import { suggestionText } from '#lib/domain/progression.js';
	import ActionBar from './ActionBar.svelte';
	import LogWheels from './LogWheels.svelte';
	import SetList from './SetList.svelte';
	import WhenField from './WhenField.svelte';

	type Props = { logging: Logging; onpick: (setId: string) => void };

	let { logging, onpick }: Props = $props();

	const logState = $derived(logging.state);
	const tz = $derived(page.data.tz!);
	const last = $derived(logging.last);

	const running = $derived(logState.kind === 'running');
	const resting = $derived(logState.kind === 'resting');
	/** Written after it was done: wheels for everything, and no clock. */
	const clockless = $derived(logging.clockless && logState.kind === 'ready');
	/** A walk that was stopped, without a rest after it. */
	const stopped = $derived(logState.kind === 'stopped');
	/** Finishing comes first, another set beside it. */
	const done = $derived(logging.enough && (resting || stopped || logState.kind === 'ready'));
	const title = $derived.by(() => {
		const before = logging.number - 1;
		const planned = logging.plan?.item.sets ?? null;
		if (done && planned !== null && before >= planned) {
			if (before > planned) return `${countText(before, 'set', 'seturi')} făcute`;
			return planned === 1 ? '1 din 1 set făcut' : `${before} din ${planned} seturi făcute`;
		}
		const number = stopped ? before : logging.number;
		return `Setul ${number}${planned !== null && number <= planned ? ` din ${planned}` : ''}`;
	});
	const doing = $derived(
		`${clockless ? 'clockless' : logState.kind}-${logging.number}-${done ? 'done' : ''}`
	);
	const showReps = $derived(logging.countsReps && (resting || clockless));
	const clock = $derived.by(() => {
		const { startingSince } = logging;
		if (startingSince !== null) return { kind: 'set', since: startingSince } as const;
		if (logState.kind === 'running') {
			return { kind: 'set', since: logState.set.startedAt } as const;
		}
		if (logState.kind === 'stopped') {
			const { startedAt, stoppedAt } = logState.after;
			return { kind: 'set', since: startedAt, until: stoppedAt } as const;
		}
		if (logState.kind === 'resting') {
			const { stoppedAt } = logState.after;
			return { kind: 'rest', since: stoppedAt, ofMs: logging.restMs } as const;
		}
		return { kind: 'set', since: null } as const;
	});
	const endedAt = $derived(logState.kind === 'ended' ? logging.entry?.finishedAt : null);
</script>

<div class="flex flex-col gap-2 pt-1 [@media(height>700px)]:gap-4 [@media(height>700px)]:pt-2">
	<div class="flex min-h-12 flex-col items-center text-center">
		<h2 class="text-lg font-semibold">{title}</h2>
		{#if endedAt}
			<p class="text-sm text-muted-foreground">
				Exercițiul s-a încheiat la {timeOf(endedAt, tz)}. Start începe altul.
			</p>
		{:else if last}
			<p class="text-sm text-balance text-muted-foreground">
				{lastTimeText(last, dayOf(now(), tz))}
			</p>
		{/if}
		{#if logging.suggestion}
			<p class="text-sm text-balance text-muted-foreground">
				{suggestionText(logging.suggestion)}
			</p>
		{/if}
	</div>

	{#if !clockless}
		<div data-shell="clock"><Clock {...clock} size="lg" {now} /></div>
	{:else if logging.canSetWhen}
		<WhenField {logging} />
	{/if}

	<LogWheels
		{logging}
		reps={showReps
			? {
					label: resting ? `Repetări la setul ${logging.number - 1}` : 'Repetări',
					value: logging.reps,
					onchange: (value: string) => logging.setReps(value)
				}
			: undefined}
		failureReps={showReps && logging.reps === FAILURE
			? {
					value: logging.failureReps,
					onchange: (reps: number | null) => logging.setFailureReps(reps)
				}
			: undefined}
		weight={logging.weightG !== null
			? {
					label: resting ? `Greutate pentru setul ${logging.number}` : 'Greutate',
					valueG: logging.weightG,
					onchange: (weightG: number) => logging.setWeight(weightG)
				}
			: undefined}
		duration={clockless && !logging.countsReps
			? { valueMs: logging.durationMs, onchange: (ms: number) => logging.setDuration(ms) }
			: undefined}
		pace={logging.logType === 'walk'
			? { value: logging.pace, onchange: (pace: Pace) => logging.setPace(pace) }
			: undefined}
	/>

	<div>
		{#if logging.coldStart}
			<div class="mx-auto w-fit pb-2"><WarningList warnings={[logging.coldStart]} /></div>
		{/if}
		<WaitingLine inline />
		<!-- The live region is always there, so that its first text is read too. -->
		<div class="relative mx-auto w-full max-w-lg">
			{#if logging.entry && logState.kind !== 'ended'}
				<SetList
					entry={logging.entry}
					record={logging.record}
					{onpick}
					newestFirst
					firstNumber={logging.firstNumber}
				/>
			{/if}
			<p
				role="status"
				class="pointer-events-none absolute top-0 right-8 flex h-12 items-center gap-1 text-sm text-muted-foreground"
			>
				{#if logging.saved}<Check class="size-4" aria-hidden="true" /> Salvat{/if}
			</p>
		</div>
	</div>
</div>

<ActionBar>
	{#if done}
		<div class="flex gap-2">
			<div class="min-w-0 flex-1">
				<ActionButton
					size="xl"
					class="px-2 text-lg min-[380px]:text-xl"
					guarded
					state={doing}
					onpress={() => logging.finish()}
				>
					Gata exercițiul
				</ActionButton>
			</div>
			<div class="shrink-0">
				<ActionButton
					size="xl"
					class="px-4 text-base"
					variant="outline"
					guarded
					state={doing}
					onpress={() => (clockless ? logging.saveUnclocked() : logging.start())}
				>
					Încă un set
				</ActionButton>
			</div>
		</div>
	{:else}
		<ActionButton
			size="xl"
			state={doing}
			variant={logging.startingSince === null ? 'default' : 'secondary'}
			onpress={() => {
				if (clockless) logging.saveUnclocked();
				else if (running) logging.stop();
				else logging.start();
			}}
		>
			{#if logging.startingSince !== null}
				Pornesc…
			{:else if clockless}
				Salvează setul
			{:else if running}
				<Square class="fill-current" aria-hidden="true" /> Stop
			{:else}
				<Play class="fill-current" aria-hidden="true" /> Start
			{/if}
		</ActionButton>
	{/if}
	{#snippet secondary()}
		{#if running}
			{@render quiet('Renunță la set', () => logging.discard())}
		{:else if resting && !done}
			{@render quiet('Sari peste pauză', () => logging.skipRest())}
		{:else if clockless && logging.canUseClock}
			{@render quiet('Cu ceas', () => (logging.clockless = false))}
		{:else if logState.kind === 'ready' && !clockless}
			{@render quiet('Scrie fără ceas', () => (logging.clockless = true))}
		{/if}
	{/snippet}
</ActionBar>

{#snippet quiet(label: string, onclick: () => void)}
	<Button variant="ghost" class="px-6 text-muted-foreground" {onclick}>{label}</Button>
{/snippet}
