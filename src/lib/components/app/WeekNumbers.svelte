<script lang="ts">
	import { countText } from '#lib/domain/format.js';
	import type { WeekNumbers } from '#lib/domain/progress.js';

	type Props = {
		now: WeekNumbers;
		/** Of the whole week before; null when the log began later. */
		before: WeekNumbers | null;
	};

	let { now, before }: Props = $props();

	/** "24 de seturi": the number, and what is said after it. */
	const split = (text: string) => text.split(/ (.*)/).slice(0, 2);
	const numbers = $derived([
		{ value: now.activeDays, unit: 'din 7 zile active', before: before?.activeDays },
		{ value: now.sets, unit: split(countText(now.sets, 'set', 'seturi'))[1], before: before?.sets },
		{ value: now.minutes, unit: 'min', before: before?.minutes }
	]);
</script>

<ul class="grid grid-cols-3 gap-x-4">
	{#each numbers as { value, unit, before } (unit)}
		<li class="flex flex-col">
			<span class="text-xl font-semibold">{value}</span>
			<span class="text-sm">{unit}</span>
			{#if before !== undefined}
				<span class="mt-1 text-xs text-muted-foreground">
					săptămâna <span class="whitespace-nowrap">trecută: {before}</span>
				</span>
			{/if}
		</li>
	{/each}
</ul>
