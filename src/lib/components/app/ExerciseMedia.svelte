<script lang="ts">
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import { Button } from '#lib/components/ui/button/index.js';
	import ModelCredit from './ModelCredit.svelte';
	import type { Media } from '#lib/domain/media.js';

	type Props = { name: string; media: Media };

	let { name, media }: Props = $props();

	let player = $state<HTMLVideoElement>();
	let paused = $state(true);
	/** Derived: new data with the same address must not start it again. */
	const source = $derived(media.video ?? media.smallVideo);

	/** Set here, so that nothing moves unwanted. */
	function start(video: HTMLVideoElement) {
		if (source) video.src = source;
		if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play(video);
	}

	function play(video: HTMLVideoElement) {
		// Refused, by the browser or by a file it can't read: the button stays.
		video.play().catch(() => {});
	}
</script>

<figure class="flex flex-col gap-2">
	<!-- From edge to edge of a phone, but never so high that the text under it can't be seen. -->
	<div
		class="relative -mx-4 aspect-6/5 max-h-[50dvh] overflow-hidden bg-card md:mx-0 md:rounded-lg"
	>
		{#if source}
			<video
				bind:this={player}
				onplay={() => (paused = false)}
				onpause={() => (paused = true)}
				{@attach start}
				poster={media.image}
				preload={media.image ? 'none' : 'metadata'}
				aria-label={name}
				muted
				loop
				playsinline
				class="size-full object-contain"
			></video>
			<Button
				variant="secondary"
				size="icon"
				class="absolute right-2 bottom-2"
				aria-label={paused ? 'Pornește videoul' : 'Oprește videoul'}
				onclick={() => player && (paused ? play(player) : player.pause())}
			>
				{#if paused}<Play aria-hidden="true" />{:else}<Pause aria-hidden="true" />{/if}
			</Button>
		{:else}
			<img src={media.image} alt={name} width="600" height="500" class="size-full object-contain" />
		{/if}
	</div>
	<figcaption class="text-xs text-muted-foreground"><ModelCredit /></figcaption>
</figure>
