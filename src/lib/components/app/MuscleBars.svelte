<script lang="ts">
	import { MUSCLE_LABELS, type Muscle } from '#lib/domain/exercise.js';
	import { DEFAULT_FILTERS, filtersToQuery } from '#lib/domain/exercise-filters.js';
	import { countText } from '#lib/domain/format.js';

	type Props = {
		/** In the order in which they are shown. */
		muscles: { muscle: Muscle; sets: number }[];
		/** Sets a week. */
		aim: number;
	};

	let { muscles, aim }: Props = $props();

	/** Room after the mark, so that reaching the aim looks like more than a full bar. */
	const BEYOND_AIM = 1.25;

	const number = new Intl.NumberFormat('ro', { maximumFractionDigits: 1 });
	const full = $derived(Math.max(aim * BEYOND_AIM, ...muscles.map(({ sets }) => sets)));
	const share = (sets: number) => `${(sets / full) * 100}%`;
	const setsText = (sets: number) =>
		Number.isInteger(sets) ? countText(sets, 'set', 'seturi') : `${number.format(sets)} seturi`;
</script>

<ul class="-my-1">
	{#each muscles as { muscle, sets } (muscle)}
		<li>
			<a
				href={`/exercitii${filtersToQuery({ ...DEFAULT_FILTERS, muscle })}`}
				class="flex min-h-11 items-center gap-3 rounded-sm -outline-offset-2 hover:bg-muted/50 active:bg-muted"
			>
				<span class="sr-only">{MUSCLE_LABELS[muscle]}, {setsText(sets)} din {aim}</span>
				<span aria-hidden="true" class="w-34 shrink-0 text-sm">{MUSCLE_LABELS[muscle]}</span>
				<span
					data-track
					aria-hidden="true"
					class="relative order-last h-2 min-w-0 flex-1 rounded-sm bg-muted"
				>
					<span
						data-value
						class="absolute inset-y-0 left-0 rounded-l-sm rounded-r-[4px] bg-foreground"
						style:width={share(sets)}
					></span>
					<span
						data-aim
						class="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-muted-foreground"
						style:left={share(aim)}
					></span>
				</span>
				<span aria-hidden="true" class="w-8 shrink-0 text-right text-sm font-medium">
					{number.format(sets)}
				</span>
			</a>
		</li>
	{/each}
</ul>
<p class="text-xs text-muted-foreground">
	Linia arată ținta: {countText(aim, 'set', 'seturi')}.
</p>
