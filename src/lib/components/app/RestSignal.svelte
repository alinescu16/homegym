<script lang="ts">
	import { page } from '$app/state';
	import { now } from '#lib/client/clock.js';
	import { log } from '#lib/client/log.svelte.js';
	import { restSkips } from '#lib/client/logging.svelte.js';
	import { signalRestEnd } from '#lib/client/signal.js';
	import { restEnded } from '#lib/domain/logging.js';

	const TICK_MS = 250;
	const DEFAULT_REST_S = 90;

	/** The set after which there is a rest now, whichever page is open. */
	const after = $derived.by(() => {
		const { open } = log;
		// A walk is one set, with nothing to rest for.
		const set = log.ready && open?.logType !== 'walk' ? open?.sets.at(-1) : undefined;
		return set && set.stoppedAt !== null && set.id !== restSkips.id ? set : null;
	});
	const since = $derived(after?.stoppedAt ?? null);
	const restS = $derived(
		page.data.exercises?.[log.open?.exerciseId ?? '']?.restS ?? DEFAULT_REST_S
	);

	let endedId = $state<string | null>(null);

	$effect(() => {
		if (since === null || !after) return;
		const { id } = after;
		let before = now();
		const timer = setInterval(() => {
			const at = now();
			if (restEnded(since, restS, before, at)) {
				endedId = id;
				signalRestEnd(page.data.restSound ?? true);
			}
			before = at;
		}, TICK_MS);
		return () => clearInterval(timer);
	});
</script>

<div role="status" class="sr-only">{after && endedId === after.id ? 'Pauză gata' : ''}</div>
