<script lang="ts">
	import { getScreen } from '#lib/client/screen.svelte.js';
	import { Editable } from '#lib/client/editable.svelte.js';
	import Switch from '#lib/components/ui/Switch.svelte';
	import type { PageData } from './$types';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';

	let { data }: { data: PageData } = $props();

	const screen = getScreen();

	const restSound = new Editable(() => data.restSound);

	const LINKS = [
		{ href: '/setari/echipament', label: 'Echipament' },
		{ href: '/setari/discuri', label: 'Discuri și bare' },
		{ href: '/setari/reguli', label: 'Reguli' },
		{ href: '/setari/claude', label: 'Claude' },
		{ href: '/setari/date', label: 'Date și copii' }
	];
</script>

<svelte:head>
	{#if screen.isShown}<title>Setări · HomeGym</title>{/if}
</svelte:head>

<div class="flex flex-col gap-4">
	<h1 class="text-xl font-semibold">Setări</h1>
	<ul class="divide-y">
		{#each LINKS as { href, label } (href)}
			<li>
				<a
					{href}
					class="flex min-h-14 items-center justify-between gap-4 rounded-sm font-medium hover:text-muted-foreground"
				>
					{label}
					<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</a>
			</li>
		{/each}
	</ul>
	<div class="-mt-4 border-t">
		<Switch
			label="Sunet la finalul pauzei"
			checked={restSound.current}
			onchange={(on: boolean) =>
				void restSound.change(on, 'PATCH', '/api/settings', { restSound: on })}
		/>
	</div>
</div>
