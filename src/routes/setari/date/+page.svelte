<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { save } from '#lib/client/save.js';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { dayOf, timeOf } from '#lib/domain/day.js';
	import { formatBytes, shortDay } from '#lib/domain/format.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const FILES = [
		{ file: 'jurnal.csv', label: 'Descarcă jurnalul (CSV)' },
		{ file: 'homegym.db', label: 'Descarcă baza de date' }
	];

	const last = $derived(data.backup.last);
	const copy = $derived(data.backup.copy);
	const when = (at: number) =>
		`${shortDay(dayOf(at, data.tz), data.today)}, ${timeOf(at, data.tz)}`;

	let isWorking = $state(false);
	let result = $state('');

	async function backUp() {
		if (isWorking) return;
		isWorking = true;
		result = 'Se face copia…';
		result = (await save('POST', '/api/backup', {})) ? 'Am făcut copia.' : '';
		isWorking = false;
	}
</script>

<svelte:head>
	<title>Date și copii · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<SubpageHeader title="Date și copii" back="/setari" />

	<section class="flex flex-col gap-4" aria-labelledby="copii">
		<div class="flex flex-col gap-1">
			<h2 id="copii" class="text-lg font-semibold">Copii de siguranță</h2>
			{#if last}
				<p>Ultima copie: {when(last.at)} · {formatBytes(last.bytes)}</p>
			{:else}
				<p>Nu există încă nicio copie.</p>
			{/if}
			<p class="text-sm text-muted-foreground">
				Se face singură în fiecare zi, în <span class="wrap-anywhere">{data.backup.folder}</span>
			</p>
		</div>
		{#if copy?.error}
			<p class="flex gap-2">
				<TriangleAlert class="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				<span class="min-w-0 wrap-anywhere">{copy.error}</span>
			</p>
		{:else if copy}
			<p class="text-sm text-muted-foreground">
				{copy.at === null ? 'Se copiază și în' : `A doua copie: ${when(copy.at)}, în`}
				<span class="wrap-anywhere">{copy.folder}</span>
			</p>
		{/if}
		<Button
			variant="outline"
			class="self-start"
			aria-busy={isWorking}
			onclick={() => void backUp()}
		>
			Fă o copie acum
		</Button>
		<p role="status" class="-mt-1 min-h-6">{result}</p>
	</section>

	<section class="flex flex-col gap-2" aria-labelledby="descarca">
		<h2 id="descarca" class="text-lg font-semibold">Descarcă</h2>
		<ul class="divide-y">
			{#each FILES as { file, label } (file)}
				<li>
					<a
						href="/api/export/{file}"
						download
						data-sveltekit-reload
						class="flex min-h-14 items-center justify-between gap-4 rounded-sm font-medium hover:text-muted-foreground"
					>
						{label}
						<Download class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	</section>

	<p class="text-sm text-pretty text-muted-foreground">
		Restaurarea se face pe calculatorul pe care rulează aplicația. Pașii sunt în README.
	</p>
</div>
