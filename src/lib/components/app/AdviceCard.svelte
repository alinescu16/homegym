<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import X from '@lucide/svelte/icons/x';
	import { pushCards } from '#lib/client/card-swipe.js';
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import WarningList from '#lib/components/app/WarningList.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { incomingId, type Advice, type AdviceItem } from '#lib/domain/advice.js';
	import type { ExerciseSummary } from '#lib/domain/exercise.js';
	import { planItemText } from '#lib/domain/log-text.js';
	import type { Load } from '#lib/domain/plates.js';
	import { planMinutes, type Warning } from '#lib/domain/rules.js';

	type Props = {
		advice: Advice;
		exercises: ExerciseSummary[];
		/** What the rules add to the proposal; of a review without Claude, what they say of the plan. */
		warnings: Warning[];
		barCounted: Record<Load, boolean>;
		oncancel: () => void;
		onaccept: (itemId: string) => void;
		ondismiss: (itemId: string) => void;
		/** The exercise itself is not wanted, here or anywhere else. */
		onhideexercise: (exerciseId: string) => void;
		/** With it the card can be put away. */
		onhide?: () => void;
	};

	let {
		advice,
		exercises,
		warnings,
		barCounted,
		oncancel,
		onaccept,
		ondismiss,
		onhideexercise,
		onhide
	}: Props = $props();

	const library = $derived(new Map(exercises.map((exercise) => [exercise.id, exercise])));
	const isReview = $derived(advice.kind === 'review');
	const byRules = $derived(advice.source !== 'claude');

	/** The exercise that comes in, with its sets, reps and weight. */
	function doseOf(item: AdviceItem) {
		const { sets, targetLow, targetHigh, weightG } = item;
		const exercise = library.get(incomingId(item) ?? '');
		if (!exercise || sets === null || targetLow === null || targetHigh === null) return null;
		return { id: item.id, exerciseId: exercise.id, exercise, sets, targetLow, targetHigh, weightG };
	}

	const rows = $derived(
		advice.items.flatMap((item) => {
			const { action, exerciseId, withExerciseId, status } = item;
			const name = library.get(exerciseId)?.name;
			const withName = library.get(withExerciseId ?? '')?.name;
			// The plan itself shows what was accepted, and only while it is still there.
			if (status !== 'open' || !name || ((action === 'swap' || action === 'move') && !withName))
				return [];
			const dose = doseOf(item);
			const text = dose && planItemText(dose, dose.exercise, barCounted[dose.exercise.load]);
			return [{ ...item, name, withName, dose, text }];
		})
	);
	const minutes = $derived(planMinutes(rows.flatMap(({ dose }) => dose ?? [])));

	let card: HTMLElement;

	let pushed = $state.raw<{ id: string; isReady: boolean } | null>(null);

	/** As in the list of exercises: to the right, out of it. */
	const push = (list: HTMLElement) =>
		pushCards(list, {
			onswipe: (swiped) => (pushed = swiped),
			onpushed: (id) => choose(onhideexercise, id)
		});

	function reveal(): void {
		const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement);
		const covered = [scrollPaddingTop, scrollPaddingBottom].map((each) => parseFloat(each) || 0);
		const fits = card.offsetHeight <= innerHeight - covered[0] - covered[1];
		// Of a long one, "nearest" would show the end when it is above.
		const block = fits ? 'nearest' : 'start';
		card.scrollIntoView({ block, behavior: isCalm ? 'auto' : 'smooth' });
	}

	/** For the page that has just asked: the button may be far below. */
	export function show(): void {
		focus();
		reveal();
	}

	let waitedFor: string | null = null;
	$effect(() => {
		const isPending = advice.status === 'pending';
		if (!isPending && waitedFor === advice.id) reveal();
		waitedFor = isPending ? advice.id : null;
	});

	/** For a press whose button goes away: the focus would be lost. */
	export function focus(): void {
		card.focus({ preventScroll: true });
	}

	function choose(choice: (id: string) => void, id: string): void {
		focus();
		choice(id);
	}
</script>

<section
	bind:this={card}
	tabindex="-1"
	aria-label={isReview ? 'Părerea despre plan' : 'Propunerea pentru azi'}
	class="flex flex-col gap-4 rounded-lg border bg-card p-4 wrap-anywhere outline-none"
>
	<!-- Always there, so that its next text is read too. -->
	<p role="status" class={advice.status === 'pending' ? 'flex items-center gap-3' : 'sr-only'}>
		{#if advice.status === 'pending'}
			<LoaderCircle
				class="size-5 shrink-0 text-muted-foreground motion-safe:animate-spin"
				aria-hidden="true"
			/>
			<span class="text-lg font-medium">Claude se gândește…</span>
		{:else}
			{byRules ? 'Propunerea e gata.' : 'Claude a răspuns.'}
		{/if}
	</p>

	{#if advice.status === 'pending'}
		<p class="-mt-2 text-sm text-pretty text-muted-foreground">
			Poate dura până la un minut. Poți pleca de aici, răspunsul te așteaptă.
		</p>
		<ActionButton state="cancel" variant="outline" size="default" guarded onpress={oncancel}>
			Nu mai aștepta
		</ActionButton>
	{:else}
		{#if advice.error}
			<p class="text-pretty text-muted-foreground">{advice.error}</p>
		{/if}

		{#if isReview && byRules}
			<div class="flex flex-col gap-2">
				<h2 class="font-semibold">Verificările aplicației:</h2>
				{#if warnings.length}
					<WarningList {warnings} />
				{:else}
					<p>Regulile nu văd nicio problemă.</p>
				{/if}
			</div>
		{:else}
			{#if byRules && rows.length}
				<h2 class="text-lg font-semibold">Propunerea aplicației</h2>
			{/if}
			{#if advice.verdict}
				<p class={['font-medium text-pretty', !isReview && 'text-lg']}>
					{advice.verdict}
				</p>
			{/if}
			{#if rows.length}
				{#if !isReview}
					<p class="-mt-2 text-sm text-muted-foreground">Durează cam {minutes} min</p>
				{/if}
				<ul
					{@attach push}
					aria-label={isReview ? 'Schimbări propuse' : 'Exerciții propuse'}
					class="-mx-4 divide-y"
				>
					{#each rows as row (row.id)}
						<li data-push={row.dose?.exerciseId} class="relative isolate overflow-hidden">
							<div class="flex flex-col gap-1 bg-card px-4 py-3">
								<div class="flex items-center gap-2">
									<div class="flex min-w-0 flex-1 flex-col">
										<span class="font-medium wrap-break-word">{@render title(row)}</span>
										{#if row.text}<span class="text-muted-foreground">{row.text}</span>{/if}
										{#if row.action === 'add' && row.withName}
											<span class="text-sm text-muted-foreground">
												înainte de <span lang="en">{row.withName}</span>
											</span>
										{/if}
									</div>
									<!-- Far enough from each other for a finger. -->
									<div class="-mr-3 flex shrink-0 gap-4">
										<Button
											variant="secondary"
											size="icon"
											class="size-12 border-input"
											onclick={() => choose(onaccept, row.id)}
										>
											<Check class="size-6" aria-hidden="true" />
											{@render about('Acceptă', row)}
										</Button>
										<Button
											variant="ghost"
											size="icon"
											class="size-12 text-muted-foreground"
											onclick={() => choose(ondismiss, row.id)}
										>
											<X aria-hidden="true" />
											{@render about('Nu', row)}
										</Button>
									</div>
								</div>
								<p class="text-sm text-pretty text-muted-foreground">{row.reason}</p>
							</div>
							{#if pushed && pushed.id === row.dose?.exerciseId}
								<div
									aria-hidden="true"
									class="absolute inset-0 -z-1 flex items-center bg-secondary px-4"
								>
									<EyeOff
										data-ready={pushed.isReady || undefined}
										class={[
											'size-6 transition-transform duration-150',
											pushed.isReady && 'scale-140'
										]}
									/>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			<WarningList {warnings} />
		{/if}
		{#if onhide}
			<Button
				variant="ghost"
				class="-my-2 -ml-3 self-start px-3 text-muted-foreground"
				onclick={onhide}
			>
				Ascunde
			</Button>
		{/if}
	{/if}
</section>

{#snippet title({ action, name, withName }: (typeof rows)[number])}
	{#if !isReview}
		<span lang="en">{name}</span>
	{:else if action === 'add'}
		Adaugă <span lang="en">{name}</span>
	{:else if action === 'remove'}
		Scoate <span lang="en">{name}</span>
	{:else if action === 'swap'}
		Schimbă <span lang="en">{name}</span> cu <span lang="en">{withName}</span>
	{:else}
		Mută <span lang="en">{name}</span> înainte de <span lang="en">{withName}</span>
	{/if}
{/snippet}

{#snippet about(answer: string, { name }: (typeof rows)[number])}
	<span class="sr-only">{answer} <span lang="en">{name}</span></span>
{/snippet}
