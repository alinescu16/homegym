<script lang="ts">
	import { page } from '$app/state';
	import { net, probe } from '#lib/client/net.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';

	const offline = $derived(page.error?.offline ?? false);
	const title = $derived(
		offline ? 'Aplicația nu răspunde' : page.status === 404 ? 'Pagina nu există' : 'Ceva n-a mers'
	);

	// The page opens by itself when the laptop is back, whoever noticed it.
	let wasReachable = true;
	$effect(() => {
		if (offline && net.reachable && !wasReachable) location.reload();
		wasReachable = net.reachable;
	});

	async function retry() {
		// A reload without the laptop would end on the error page of the browser.
		if (await probe()) location.reload();
	}
</script>

<svelte:head>
	<title>{title} · HomeGym</title>
</svelte:head>

<div class="flex flex-col items-start gap-6">
	<div class="flex flex-col gap-2">
		<h1 class="text-xl font-semibold">{title}</h1>
		{#if offline}
			<p class="text-muted-foreground">Seturile tale sunt păstrate pe acest dispozitiv.</p>
		{/if}
	</div>
	{#if offline}
		<Button onclick={retry}>Încearcă din nou</Button>
	{:else}
		<Button href="/">Înapoi la Azi</Button>
	{/if}
</div>
