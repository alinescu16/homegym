<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import X from '@lucide/svelte/icons/x';
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import WarningList from '#lib/components/app/WarningList.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Advice, AdviceItem } from '#lib/domain/advice.js';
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
		/** With it the card can be put away. */
		onhide?: () => void;
	};

	let { advice, exercises, warnings, barCounted, oncancel, onaccept, ondismiss, onhide }: Props =
		$props();

	const library = $derived(new Map(exercises.map((exercise) => [exercise.id, exercise])));
	const isReview = $derived(advice.kind === 'review');
	/** The card stands above the plan it is about. */
	const isOnPlan = $derived(advice.kind !== 'complete');
	const byRules = $derived(advice.source !== 'claude');

	/** The exercise that comes in, with its sets, reps and weight. */
	function doseOf(item: AdviceItem) {
		const { action, exerciseId, withExerciseId, sets, targetLow, targetHigh, weightG } = item;
		if (action !== 'add' && action !== 'swap') return null;
		const exercise = library.get(action === 'add' ? exerciseId : (withExerciseId ?? ''));
		if (!exercise || sets === null || targetLow === null || targetHigh === null) return null;
		return { id: item.id, exerciseId: exercise.id, exercise, sets, targetLow, targetHigh, weightG };
	}

	const rows = $derived(
		advice.items.flatMap((item) => {
			const { action, exerciseId, withExerciseId, status } = item;
			const name = library.get(exerciseId)?.name;
			const withName = library.get(withExerciseId ?? '')?.name;
			// The plan already shows what was accepted.
			const isGone = status === 'dismissed' || (isOnPlan && status === 'accepted');
			if (isGone || !name || ((action === 'swap' || action === 'move') && !withName)) return [];
			const dose = doseOf(item);
			const text = dose && planItemText(dose, dose.exercise, barCounted[dose.exercise.load]);
			return [{ ...item, name, withName, dose, text }];
		})
	);
	const minutes = $derived(planMinutes(rows.flatMap(({ dose }) => dose ?? [])));

	let card: HTMLElement;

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

	function choose(choice: (itemId: string) => void, itemId: string): void {
		focus();
		choice(itemId);
	}
</script>

<section
	bind:this={card}
	tabindex="-1"
	aria-label={isReview ? 'Părerea despre plan' : 'Propunerea pentru azi'}
	class={[
		'flex flex-col gap-4 wrap-anywhere outline-none',
		isOnPlan && 'rounded-lg border bg-card p-4'
	]}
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
				<ul aria-label={isReview ? 'Schimbări propuse' : 'Exerciții propuse'} class="divide-y">
					{#each rows as row (row.id)}
						<li class="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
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
								{#if row.status === 'accepted'}
									<span class="flex min-h-11 shrink-0 items-center gap-1 text-sm">
										<Check class="size-4" aria-hidden="true" /> În plan
									</span>
								{:else}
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
								{/if}
							</div>
							<p class="text-sm text-pretty text-muted-foreground">{row.reason}</p>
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
