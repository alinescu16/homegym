<script lang="ts">
	import ExerciseInstructions from '#lib/components/app/ExerciseInstructions.svelte';
	import ExerciseMedia from '#lib/components/app/ExerciseMedia.svelte';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import { targetText, type ExerciseDetail } from '#lib/domain/exercise.js';

	import type { Media } from '#lib/domain/media.js';

	type Props = { open: boolean; exercise: ExerciseDetail; media: Media | null };

	let { open = $bindable(), exercise, media }: Props = $props();
</script>

<Drawer bind:open title={exercise.name} description={targetText(exercise)}>
	<div class="flex flex-col gap-6">
		{#if media}<ExerciseMedia name={exercise.name} {media} />{/if}
		<ExerciseInstructions {exercise} />
	</div>
</Drawer>
