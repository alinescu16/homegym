<script lang="ts">
	import { untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { follow, isFetched } from '#lib/client/video-ahead.js';
	import { getScreen } from '#lib/client/screen.svelte.js';
	import { keep } from '#lib/client/video-pool.js';

	type Props = { image: string; video: string | undefined };

	let { image, video }: Props = $props();

	/** Cards that only pass by while the list is flung don't ask for their video. */
	const SETTLE_MS = 200;
	/** Of one that was fetched ahead. */
	const READY_MS = 50;

	/** Derived: new data with the same address must not start it again. */
	const source = $derived(video);

	const screen = getScreen();
	let inView = $state(false);
	/** Since it was first seen: off the screen it only pauses, so that it goes on from there. */
	let isLoaded = $state(false);
	let isShown = $state(false);
	let hasFailed = false;

	/** Beside the screen that is shown, a finger may bring it halfway: that is only its picture. */
	const isSeen = $derived(inView && screen.isShown);

	function watch(card: Element) {
		const observer = new IntersectionObserver(
			(entries) => (inView = entries.at(-1)!.isIntersecting),
			{ threshold: 0.5 }
		);
		observer.observe(card);
		return () => observer.disconnect();
	}

	$effect(() => {
		if (!isSeen) {
			if (hasFailed) isLoaded = false;
			return;
		}
		if (untrack(() => isLoaded)) return;
		const wait = source && isFetched(source) ? READY_MS : SETTLE_MS;
		const timer = setTimeout(() => (isLoaded = true), wait);
		return () => clearTimeout(timer);
	});

	const ahead = (card: Element) =>
		source && screen.isShown && !prefersReducedMotion.current ? follow(card, source) : undefined;

	function load(player: HTMLVideoElement) {
		hasFailed = false;
		player.src = source!;
		showWhenReady(player);
		$effect(() => {
			// Refused, or a file that can't be read: the picture under it stays.
			if (isSeen) player.play().catch(() => {});
			else player.pause();
		});
		const forget = keep(player, () => (isLoaded = false));
		return () => {
			forget();
			isShown = false;
			// Removing the element alone keeps its decoder and its download for a while.
			player.pause();
			player.removeAttribute('src');
			player.load();
		};
	}

	/** The picture stays until the same moment of the video is really drawn. */
	function showWhenReady(player: HTMLVideoElement) {
		const start = Number(/#t=([\d.]+)$/.exec(source!)?.[1] ?? 0);
		player.requestVideoFrameCallback((_, { mediaTime }) => {
			if (mediaTime + 0.1 < Math.min(start, player.duration - 0.1)) showWhenReady(player);
			else isShown = true;
		});
	}
</script>

<!-- Decoration: the name is beside it. -->
<span
	class="relative block aspect-6/5 w-full overflow-hidden bg-muted"
	{@attach watch}
	{@attach ahead}
>
	<img
		src={image}
		alt=""
		width="600"
		height="500"
		loading="lazy"
		decoding="async"
		class="size-full object-cover"
	/>
	{#if source && isLoaded && !prefersReducedMotion.current}
		<video
			{@attach load}
			onerror={() => {
				hasFailed = true;
				isShown = false;
			}}
			muted
			loop
			playsinline
			disablepictureinpicture
			aria-hidden="true"
			tabindex="-1"
			class={['absolute inset-0 size-full object-cover', !isShown && 'opacity-0']}
		></video>
	{/if}
</span>
