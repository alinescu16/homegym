<script lang="ts">
	import { Editable } from '#lib/client/editable.svelte.js';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Switch from '#lib/components/ui/Switch.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const useClaude = new Editable(() => data.useClaude);

	/** Longer than the laptop waits for Claude. */
	const TIMEOUT_MS = 70_000;

	let testing = $state(false);
	let result = $state('');

	/** Not through `save()`, which gives up sooner and would hold up every other change. */
	async function test() {
		if (testing) return;
		testing = true;
		result = 'Se testează…';
		try {
			const response = await fetch('/api/claude/test', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				signal: AbortSignal.timeout(TIMEOUT_MS),
				body: '{}'
			});
			const { ms, error } = (await response.json()) as { ms?: number; error?: string };
			result =
				ms === undefined
					? (error ?? 'Testul nu a mers.')
					: `Claude răspunde. A durat ${Math.max(1, Math.round(ms / 1000))} s.`;
		} catch {
			result = 'Aplicația nu răspunde.';
		}
		testing = false;
	}
</script>

<svelte:head>
	<title>Claude · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<SubpageHeader title="Claude" back="/setari" />
	<p class="text-sm text-pretty text-muted-foreground">
		Claude își dă părerea despre plan și propune exerciții, prin Claude Code de pe calculatorul pe
		care rulează aplicația și planul tău. Primește seturile, planul și exercițiile, niciodată notele
		tale.
	</p>
	<div class="flex flex-col gap-3">
		<Button variant="outline" class="self-start" aria-busy={testing} onclick={() => void test()}>
			Testează legătura
		</Button>
		<p role="status" class="min-h-6 text-pretty">{result}</p>
	</div>
	<div class="border-t">
		<Switch
			label="Folosește Claude"
			description="Fără el, propunerile vin din regulile aplicației."
			checked={useClaude.current}
			onchange={(on: boolean) =>
				void useClaude.change(on, 'PATCH', '/api/settings', { useClaude: on })}
		/>
	</div>
</div>
