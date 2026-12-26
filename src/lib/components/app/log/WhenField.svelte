<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import { page } from '$app/state';
	import { now } from '#lib/client/clock.js';
	import type { Logging } from '#lib/client/logging.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import DateTimeField from '#lib/components/ui/DateTimeField.svelte';
	import { dayOf, timeOf } from '#lib/domain/day.js';
	import { formatDay } from '#lib/domain/format.js';

	type Props = { logging: Logging };

	let { logging }: Props = $props();

	let open = $state(false);
	const tz = $derived(page.data.tz!);
	const text = $derived.by(() => {
		const day = formatDay(dayOf(logging.when, tz), dayOf(now(), tz));
		return `${day.toLowerCase()}, ${timeOf(logging.when, tz)}`;
	});
</script>

<div class="flex flex-col items-center gap-3">
	<Button variant="ghost" class="font-normal" aria-expanded={open} onclick={() => (open = !open)}>
		<span><span class="text-muted-foreground">Când:</span> {text}</span>
		<Pencil class="size-4 text-muted-foreground" aria-hidden="true" />
	</Button>
	{#if open}
		<DateTimeField
			label="Data și ora"
			{tz}
			maxMs={now()}
			valueMs={logging.when}
			onchange={(ms: number) => logging.setWhen(ms)}
		/>
	{/if}
</div>
