<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { page } from '$app/state';
	import { logHref } from '#lib/client/start.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { timeOf } from '#lib/domain/day.js';
	import { daySummary } from '#lib/domain/day-summary.js';
	import { countText } from '#lib/domain/format.js';
	import type { EntryWithSets } from '#lib/domain/log.js';
	import { groupSets } from '#lib/domain/log-text.js';

	type Props = {
		/** Of this day, by their start. */
		entries: EntryWithSets[];
		day: string;
	};

	let { entries, day }: Props = $props();

	const total = $derived(daySummary(day, entries));
</script>

<p class="text-muted-foreground">
	{countText(total.sets, 'set', 'seturi')} · {total.minutes} min de lucru
</p>
<ul aria-label="Exerciții făcute" class="divide-y">
	{#each entries as entry (entry.id)}
		<li>
			<a
				href={logHref(entry)}
				class="flex min-h-14 items-center gap-3 rounded-sm py-3 -outline-offset-2 hover:bg-muted/50 active:bg-muted"
			>
				<time class="w-11 shrink-0 self-start text-muted-foreground">
					{timeOf(entry.startedAt, page.data.tz!)}
				</time>
				<span class="flex min-w-0 flex-1 flex-col gap-0.5">
					<span lang="en" class="font-medium wrap-break-word">
						{page.data.exercises?.[entry.exerciseId]?.name ?? entry.exerciseName}
					</span>
					<span class="text-muted-foreground">{groupSets(entry) || 'primul set e pornit'}</span>
					{#if entry.note}
						<Badge variant="secondary" class="mt-1">Notă</Badge>
					{/if}
				</span>
				<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
			</a>
		</li>
	{/each}
</ul>
