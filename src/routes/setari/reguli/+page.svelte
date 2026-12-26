<script lang="ts">
	import { Editable } from '#lib/client/editable.svelte.js';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { showUndo } from '#lib/components/ui/toasts.js';
	import { DEFAULT_LIMITS, LIMIT_RANGES, type Limits } from '#lib/domain/rules.js';
	import type { PageProps } from './$types';
	import LimitField from './LimitField.svelte';

	let { data }: PageProps = $props();

	const FIELDS: { key: keyof Limits; label: string; unit?: string }[] = [
		{ key: 'dayMax', label: 'Seturi pe zi, cel mult' },
		{ key: 'weekMax', label: 'Seturi pe săptămână, cel mult' },
		{ key: 'weekAim', label: 'Seturi pe săptămână, ținta' },
		{ key: 'jumpPercent', label: 'Mai multe seturi decât de obicei, cel mult', unit: '%' },
		{ key: 'recoveryMax', label: 'Seturi pe mușchi, două zile la rând' }
	];

	const limits = new Editable<Limits>(() => data.limits);

	const change = (next: Limits, sent: Partial<Limits> | null) =>
		void limits.change(next, 'PATCH', '/api/settings', { limits: sent });

	function reset() {
		const before = limits.current;
		change(DEFAULT_LIMITS, null);
		showUndo({
			message: 'Am revenit la valorile inițiale.',
			onundo: () => change(before, before),
			onexpire: () => {}
		});
	}
</script>

<svelte:head>
	<title>Reguli · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<SubpageHeader title="Reguli" back="/setari" />
	<div class="flex flex-col gap-1 text-sm text-pretty text-muted-foreground">
		<p>
			Seturi pentru fiecare mușchi. Un set contează întreg pentru mușchii principali și pe jumătate
			pentru cei care ajută.
		</p>
		<p>Peste limite primești doar un sfat, nimic nu se blochează.</p>
	</div>
	<div class="grid gap-6 md:grid-cols-2">
		{#each FIELDS as { key, label, unit } (key)}
			<LimitField
				{label}
				{unit}
				range={LIMIT_RANGES[key]}
				limit={limits.current[key]}
				onchange={(limit: number) => change({ ...limits.current, [key]: limit }, { [key]: limit })}
			/>
		{/each}
	</div>
	<Button variant="outline" class="self-start" onclick={reset}>Revino la valorile inițiale</Button>
</div>
