<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import type { Reorder } from '#lib/client/reorder.svelte.js';
	import type { Session } from '#lib/client/session.svelte.js';
	import CardMedia from '#lib/components/app/CardMedia.svelte';
	import SwipeRow from '#lib/components/app/SwipeRow.svelte';
	import WarningList from '#lib/components/app/WarningList.svelte';
	import type { CheckedItem } from '#lib/domain/plan-check.js';
	import type { Warning, WarningId } from '#lib/domain/rules.js';

	type Props = {
		session: Session;
		item: CheckedItem;
		index: number;
		/** Those that only this exercise causes. */
		warnings?: Warning[];
		/** For the warnings that can be put away. */
		ondismiss?: Partial<Record<WarningId, () => void>>;
		/** With it the row can be dragged; its list has to be the one of `reorder`. */
		reorder?: Reorder;
		/** What it lies on. */
		surface?: string;
	};

	let {
		session,
		item,
		index,
		warnings = [],
		ondismiss,
		reorder,
		surface = 'bg-background'
	}: Props = $props();

	const { exercise, sets, logged, done } = $derived(item);
	/** Its entry is the one going on. */
	const isOpen = $derived(session.underWay?.id === item.id);
	const isLifted = $derived(reorder?.isLifted(item.id));
</script>

<li
	data-id={item.id}
	data-lifted={isLifted || undefined}
	class={[
		'relative select-none [-webkit-touch-callout:none]',
		isLifted && 'z-1 shadow-lg shadow-black/60',
		reorder?.isMoving(item.id) && 'transition-transform duration-150 motion-reduce:transition-none'
	]}
	style:transform={reorder?.shift(item.id, index)}
>
	<SwipeRow
		onremove={() => session.remove(item.id)}
		disabled={reorder?.isOn}
		contentClass={isLifted ? 'bg-secondary' : surface}
	>
		<div class="flex items-center">
			<button
				type="button"
				aria-haspopup="dialog"
				class="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-sm py-1.5 text-left -outline-offset-2 hover:bg-muted/50 active:bg-muted"
				onclick={() => session.open(item.id)}
			>
				{#if exercise.image}
					<!-- As high as the two lines beside it, with the 6:5 of the picture. -->
					<span class="pointer-events-none w-[4.2rem] shrink-0 overflow-hidden rounded-sm">
						<CardMedia image={exercise.image} video={exercise.video} />
					</span>
				{/if}
				<span class="flex min-w-0 flex-1 flex-col">
					<span lang="en" class="max-w-full leading-5 font-medium wrap-break-word">
						{exercise.name}
					</span>
					<span class="flex flex-wrap items-center gap-x-2 text-muted-foreground">
						<span>{session.text(item)}</span>
						{#if done || logged > 0 || isOpen}
							<span class="flex items-center gap-1 text-sm text-foreground">
								{#if done}<Check class="size-4" aria-hidden="true" /> Făcut{/if}
								{#if !done || logged < sets}
									<span>{done ? '· ' : ''}{logged} din {sets} seturi</span>
								{/if}
							</span>
						{/if}
					</span>
				</span>
				{#if !reorder}
					<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
				{/if}
			</button>
			{#if reorder}
				<button
					type="button"
					data-handle
					aria-label="Mută {exercise.name}"
					aria-describedby="cum-se-muta"
					class="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground -outline-offset-2 active:cursor-grabbing"
					onkeydown={(event) => void reorder.key(event, item.id)}
				>
					<GripVertical class="size-5" aria-hidden="true" />
				</button>
			{/if}
		</div>
		{#if warnings.length}
			<div class="pb-3"><WarningList {warnings} {ondismiss} /></div>
		{/if}
	</SwipeRow>
</li>
