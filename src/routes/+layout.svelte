<script lang="ts">
	import './layout.css';
	import { onMount } from 'svelte';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { bySwipe, swipePages } from '#lib/client/page-swipe.js';
	import { keepUndos } from '#lib/client/session.svelte.js';
	import { shell } from '#lib/client/shell.svelte.js';
	import { startSync } from '#lib/client/sync.js';
	import { rememberTab, returnToPlace, tabHref } from '#lib/client/tab-memory.svelte.js';
	import { animate } from '#lib/client/transitions.js';
	import OpenBar from '#lib/components/app/OpenBar.svelte';
	import RestSignal from '#lib/components/app/RestSignal.svelte';
	import TabBar from '#lib/components/app/TabBar.svelte';
	import { TABS } from '#lib/components/app/tabs.js';
	import WaitingLine from '#lib/components/app/WaitingLine.svelte';
	import Toasts from '#lib/components/ui/Toasts.svelte';
	import Screens from './Screens.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(startSync);
	onNavigate(rememberTab);
	afterNavigate(returnToPlace);
	afterNavigate(() => keepUndos(isScreen));
	onNavigate((navigation) => bySwipe(navigation) ?? animate(navigation));

	const PAGE =
		'mx-auto w-full max-w-(--page-width) pt-[calc(env(safe-area-inset-top)+var(--open-top)+1rem)] pr-[calc(env(safe-area-inset-right)+1rem)] pb-[calc(var(--covered-height)+1.5rem)] pl-[calc(env(safe-area-inset-left)+1rem)]';
	const isScreen = $derived(!page.error && TABS.some(({ href }) => href === page.route.id));
	const showTabs = $derived(!page.data.hideTabs);
	/** There "Continuă" shows the same, unless an error stands in its place. */
	const hasContinue = $derived(page.route.id === '/' && !page.error);
	/** That page shows the line itself, among its controls. */
	const logging = $derived(page.route.id === '/log/[entryId]' && !page.error);
</script>

<a
	href="#continut"
	class="fixed top-[calc(env(safe-area-inset-top)+0.5rem)] left-[calc(env(safe-area-inset-left)+0.5rem)] z-20 flex h-11 items-center rounded-lg bg-popover px-4 font-medium not-focus:sr-only"
>
	Sari la conținut
</a>

{#if showTabs}
	<div
		data-shell="tabs"
		class="fixed inset-x-0 bottom-0 z-10 border-t bg-background pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] md:inset-y-0 md:right-auto md:w-[calc(5rem+env(safe-area-inset-left))] md:border-t-0 md:border-r md:pt-[calc(env(safe-area-inset-top)+0.5rem)] md:pr-0"
	>
		<TabBar items={TABS} pathname={page.url.pathname} addressOf={tabHref} />
	</div>
	{#if !hasContinue}<OpenBar />{/if}
{/if}

<!-- As high as the screen: a short page is swiped by its empty part too. -->
<div
	{@attach swipePages}
	class={['min-h-dvh touch-pan-y touch-pinch-zoom overflow-x-clip', showTabs && 'md:pl-20']}
>
	<main id="continut" tabindex="-1" class={['outline-none', !isScreen && PAGE]}>
		{#if isScreen}<Screens class={PAGE} />{/if}
		{@render children()}
	</main>
</div>

<RestSignal />
{#if !logging}<WaitingLine />{/if}
<Toasts side={shell.actions ? 'top' : 'bottom'} />
