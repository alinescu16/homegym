<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { page } from '$app/state';
	import { now } from '#lib/client/clock.js';
	import { log } from '#lib/client/log.svelte.js';
	import { openClock } from '#lib/client/logging.svelte.js';
	import { logHref } from '#lib/client/start.js';
	import Clock from '#lib/components/ui/Clock.svelte';

	const entry = $derived(log.open);
	const clock = $derived(openClock());
	const name = $derived(
		entry && (page.data.exercises?.[entry.exerciseId]?.name ?? entry.exerciseName)
	);
</script>

{#if entry}
	<!-- Above the tabs on the phone, at the top on the tablet. -->
	<nav aria-label="Exercițiul în curs">
		<a
			href={logHref(entry)}
			data-shell="open"
			data-bar
			class="fixed right-0 bottom-[calc(var(--tabs-height)-3.5rem)] left-(--tabs-width) z-10 flex h-14 items-center gap-3 border-t bg-card pr-[calc(env(safe-area-inset-right)+1rem)] pl-[calc(env(safe-area-inset-left)+1rem)] -outline-offset-2 active:bg-muted md:top-0 md:bottom-auto md:h-[calc(env(safe-area-inset-top)+3.5rem)] md:border-t-0 md:border-b md:pt-[env(safe-area-inset-top)] md:pl-4"
		>
			<span lang="en" class="min-w-0 flex-1 truncate font-medium">{name}</span>
			{#if clock}
				<Clock {...clock} size="sm" {now} />
			{:else}
				<span class="text-muted-foreground">Continuă</span>
			{/if}
			<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
		</a>
	</nav>
{/if}
