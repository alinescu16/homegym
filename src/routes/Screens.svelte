<script lang="ts" module>
	import Today from './Screen.svelte';
	import Exercises from './exercitii/Screen.svelte';
	import Progress from './progres/Screen.svelte';
	import Settings from './setari/Screen.svelte';

	const SCREENS = {
		'/': Today,
		'/exercitii': Exercises,
		'/progres': Progress,
		'/setari': Settings
	} as Record<string, Component<{ data: unknown }>>;

	/** The page that was asked for comes first; then one screen at a time, when nothing else is on. */
	const SETTLE_MS = 200;
	const FIRST_MS = 500;
	const NEXT_MS = 150;
</script>

<script lang="ts">
	import { onMount, tick, untrack, type Component } from 'svelte';
	import { onNavigate, preloadData } from '$app/navigation';
	import { page } from '$app/state';
	import { isSwiping } from '#lib/client/page-swipe.js';
	import { leftAt, tabHref } from '#lib/client/tab-memory.svelte.js';
	import { TABS } from '#lib/components/app/tabs.js';
	import type { Screen } from '#lib/client/screen.svelte.js';
	import ScreenFrame from './ScreenFrame.svelte';

	let { class: className }: { class: string } = $props();

	/** What a screen has read, by the names of its parts. */
	type Parts = Record<string, unknown>;
	type Kept = { data: Parts; url: Screen['url'] };
	/** What the screens that aren't shown were last given; for a moment also of the one that comes. */
	let kept = $state.raw<Partial<Record<string, Kept>>>({});

	/** A part that says the same stays the same: what is made from it isn't made again. */
	function steady(last: Parts | undefined, next: Parts): Parts {
		if (!last || last === next) return next;
		const isSame = (key: string) => JSON.stringify(last[key]) === JSON.stringify(next[key]);
		return Object.fromEntries(
			Object.entries(next).map(([key, part]) => [key, isSame(key) ? last[key] : part])
		);
	}

	const shown = $derived(page.url.pathname);
	/** What it stood ready with, until there is time to compare that with what was read since. */
	const ready = $derived.by(() => {
		const own = kept[shown];
		return own?.url.search === page.url.search ? own.data : null;
	});
	let settled = $state.raw<{ from: Parts; data: Parts } | null>(null);
	const shownData = $derived(
		settled?.from === page.data ? settled.data : (ready ?? (page.data as Parts))
	);
	const place = $derived(TABS.findIndex(({ href }) => href === shown));
	const beside = $derived([TABS[place + 1], TABS[place - 1]].flatMap((tab) => tab?.href ?? []));

	// The one that goes away stays as it is.
	onNavigate(({ from }) => {
		if (from?.url.pathname !== shown) return;
		const left: Kept = { data: shownData, url: page.url };
		kept = { ...kept, [shown]: left };
	});

	let isGone = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let idle = 0;

	const later = (ms: number, run: () => void) => {
		clearTimeout(timer);
		cancelIdleCallback(idle);
		timer = setTimeout(() => (idle = requestIdleCallback(run, { timeout: 1000 })), ms);
	};

	function settle() {
		if (isGone) return;
		if (isSwiping()) return later(SETTLE_MS, settle);
		if (kept[shown]) {
			const from = page.data as Parts;
			if (ready) settled = { from, data: steady(ready, from) };
			kept = { ...kept, [shown]: undefined };
		}
		const hrefs = beside;
		later(FIRST_MS, () => void prepare(hrefs));
	}

	/** Reads what the screens beside need, and makes them or brings them up to date. */
	async function prepare([href, ...rest]: string[]) {
		if (!href || isGone) return;
		if (isSwiping() || document.hidden) return later(NEXT_MS, () => void prepare([href, ...rest]));
		const { url, data } = page;
		const address = tabHref(href);
		const read = await preloadData(address).catch(() => null);
		// Something changed meanwhile: that began anew.
		if (isGone || page.url !== url || page.data !== data) return;
		if (isSwiping()) return later(NEXT_MS, () => void prepare([href, ...rest]));
		if (read?.type === 'loaded' && read.status === 200) {
			kept = {
				...kept,
				[href]: { data: steady(kept[href]?.data, read.data), url: new URL(address, location.href) }
			};
			await tick();
		}
		if (rest.length) later(NEXT_MS, () => void prepare(rest));
	}

	const addresses = $derived(beside.map(tabHref).join());
	onMount(() => () => {
		isGone = true;
		clearTimeout(timer);
		cancelIdleCallback(idle);
	});
	$effect(() => {
		void [page.data, shown, addresses];
		untrack(() => later(SETTLE_MS, settle));
	});
</script>

{#each TABS as { href }, index (href)}
	{#if href === shown || kept[href]}
		<ScreenFrame
			{href}
			isShown={href === shown}
			url={href === shown ? page.url : kept[href]!.url}
			side={index === place - 1 ? 'before' : index === place + 1 ? 'after' : null}
			y={leftAt(href)}
			class={className}
		>
			{@render content(SCREENS[href], href === shown ? shownData : kept[href]!.data)}
		</ScreenFrame>
	{/if}
{/each}

{#snippet content(Content: Component<{ data: unknown }>, data: unknown)}
	<Content {data} />
{/snippet}
