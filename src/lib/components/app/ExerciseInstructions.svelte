<script lang="ts">
	import type { ExerciseDetail } from '#lib/domain/exercise.js';

	type Props = { exercise: ExerciseDetail };

	let { exercise }: Props = $props();

	const textLang = $derived(exercise.textLang === 'en' ? 'en' : undefined);
</script>

<section class="flex flex-col gap-2">
	<h2 class="font-semibold">Cum se face</h2>
	<ol lang={textLang} class="flex list-decimal flex-col gap-2 pl-6 marker:text-muted-foreground">
		{#each exercise.steps as step, index (index)}
			<li class="pl-1 text-pretty">{step}</li>
		{/each}
	</ol>
</section>
<section class="flex flex-col gap-2">
	<h2 class="font-semibold">De ce</h2>
	<p lang={textLang} class="text-pretty">{exercise.benefit}</p>
</section>
