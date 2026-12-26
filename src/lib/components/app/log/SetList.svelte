<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import type { EntryWithSets } from '#lib/domain/log.js';
	import { setText } from '#lib/domain/log-text.js';

	type Props = {
		entry: EntryWithSets;
		/** The id of the set that was more than ever before. */
		record: string | null;
		/** Opens the corrections of a set. */
		onpick: (setId: string) => void;
		/** While logging: the set just done then stays in sight, however many there are. */
		newestFirst?: boolean;
		/** When the plan counts sets from before this entry. */
		firstNumber?: number;
	};

	let { entry, record, onpick, newestFirst = false, firstNumber = 1 }: Props = $props();

	const rows = $derived.by(() => {
		const done = entry.sets
			.map((set, index) => ({ set, number: firstNumber + index, text: setText(entry, index) }))
			.filter(({ set }) => set.startedAt === null || set.stoppedAt !== null);
		return newestFirst ? done.reverse() : done;
	});
</script>

{#if rows.length}
	<ol aria-label="Seturi" reversed={newestFirst} class="divide-y">
		{#each rows as { set, number, text } (set.id)}
			<li>
				<button
					type="button"
					aria-haspopup="dialog"
					class="flex min-h-12 w-full items-center gap-3 rounded-sm py-2 text-left -outline-offset-2 hover:bg-muted/50 active:bg-muted"
					onclick={() => onpick(set.id)}
				>
					<span class="w-6 shrink-0 text-right text-muted-foreground">{number}.</span>
					<span class="min-w-0 flex-1">
						{text}{#if set.id === record}<span class="sr-only">, record</span>{/if}
					</span>
					{#if set.id === record}
						<Badge variant="secondary" aria-hidden="true">Record</Badge>
					{/if}
					<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</button>
			</li>
		{/each}
	</ol>
{/if}
