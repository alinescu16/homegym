<script lang="ts">
	import { formatDate } from '#lib/domain/format.js';

	type Props = {
		title: string;
		/** The one chosen in the calendar below. */
		day: string;
	};

	let { title, day }: Props = $props();

	const date = $derived(formatDate(day));
	/** "sâmbătă," and "26 decembrie", each on its line. */
	const lines = $derived(date.split(/(?<=,) /));
</script>

<header class="flex items-center justify-between gap-3">
	<h1 class="text-xl font-semibold first-letter:uppercase">{title}</h1>
	{#if title !== date}
		<p class="text-right leading-5 text-muted-foreground">
			<time datetime={day}>
				{lines[0]}<br />
				{lines[1]}
			</time>
		</p>
	{/if}
</header>
