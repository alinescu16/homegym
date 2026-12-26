<script module lang="ts">
	/** The undo toast of each removed size. They outlive the page, so this does too. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing shows it
	const undos = new Map<number, string>();
</script>

<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { FieldLegend, FieldSet } from '@ui-sdk/svelte/field';
	import { Editable } from '#lib/client/editable.svelte.js';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { dismissToast, showUndo } from '#lib/components/ui/toasts.js';
	import type { EquipmentId } from '#lib/domain/equipment.js';
	import { formatKg } from '#lib/domain/format.js';
	import {
		LIMITS_G,
		MAX_PLATE_SIZES,
		weightsText,
		type BarId,
		type Bars,
		type Load,
		type Plate
	} from '#lib/domain/plates.js';
	import type { PageProps } from './$types';
	import AddPlate from './AddPlate.svelte';
	import PlateRow from './PlateRow.svelte';
	import WeightField from './WeightField.svelte';

	let { data }: PageProps = $props();

	const LINES: { load: Load; name: string; needs: EquipmentId[] }[] = [
		{ load: 'barbell', name: 'Bara olimpică', needs: ['bar'] },
		{ load: 'zbar', name: 'Bara Z', needs: ['zbar'] },
		{ load: 'landmine', name: 'Landmine', needs: ['bar', 'landmine'] },
		{ load: 'dumbbell_pair', name: 'Două gantere', needs: ['dumbbells'] },
		{ load: 'dumbbell_single', name: 'O ganteră', needs: ['dumbbells'] },
		{ load: 'plate', name: 'Un disc ținut în mâini', needs: ['plate'] },
		{ load: 'neckstrap', name: 'Cureaua pentru cap și gât', needs: ['neckstrap'] },
		{ load: 'wristroller', name: 'Rola pentru încheietură', needs: ['wristroller'] }
	];
	const BARS: { id: BarId; name: string; needs: EquipmentId }[] = [
		{ id: 'olympic', name: 'Bara olimpică', needs: 'bar' },
		{ id: 'z', name: 'Bara Z', needs: 'zbar' },
		{ id: 'dumbbell', name: 'Bara ganterei', needs: 'dumbbells' }
	];

	const bars = new Editable<Bars>(() => data.bars);
	const plates = new Editable<Plate[]>(() => data.plates);
	let adding = $state(false);

	const owned = (id: EquipmentId) => data.equipment[id].owned;
	const lines = $derived(LINES.filter(({ needs }) => needs.every(owned)));
	const ownedBars = $derived(BARS.filter(({ needs }) => owned(needs)));

	const without = (weightG: number) => plates.current.filter((p) => p.weightG !== weightG);

	// A size that no longer fits would be refused, so its undo goes away.
	$effect(() => {
		const sizes = plates.current.map(({ weightG }) => weightG);
		if (sizes.length < MAX_PLATE_SIZES) return;
		for (const [weightG, toast] of undos) if (!sizes.includes(weightG)) dismissToast(toast);
	});

	function setPlate(plate: Plate) {
		void plates.change(
			[...without(plate.weightG), plate].sort((a, b) => a.weightG - b.weightG),
			'PUT',
			`/api/plates/${plate.weightG}`,
			{ count: plate.count }
		);
	}

	function removePlate(plate: Plate) {
		void plates.change(without(plate.weightG), 'DELETE', `/api/plates/${plate.weightG}`);
		const earlier = undos.get(plate.weightG);
		if (earlier !== undefined) dismissToast(earlier);
		const toast = showUndo({
			message: `Am scos discurile de ${formatKg(plate.weightG)}.`,
			onundo: () => {
				undos.delete(plate.weightG);
				setPlate(plate);
			},
			onexpire: () => {
				if (undos.get(plate.weightG) === toast) undos.delete(plate.weightG);
			}
		});
		undos.set(plate.weightG, toast);
	}

	function setBar(id: BarId, change: Partial<Bars[BarId]>) {
		const all = bars.current;
		void bars.change(
			{ ...all, [id]: { ...all[id], ...change } },
			'PATCH',
			`/api/bars/${id}`,
			change
		);
	}
</script>

<svelte:head>
	<title>Discuri și bare · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-4">
	<SubpageHeader title="Discuri și bare" back="/setari" />

	{#if lines.length === 0}
		<Empty.Root>
			<Empty.Header>
				<Empty.Title>Alege întâi echipamentul</Empty.Title>
				<Empty.Description>Aici apar bara și ganterele pe care le ai.</Empty.Description>
			</Empty.Header>
			<Empty.Content>
				<Button variant="secondary" href="/setari/echipament">Echipament</Button>
			</Empty.Content>
		</Empty.Root>
	{:else}
		<div class="flex flex-col gap-8">
			<section class="flex flex-col gap-2">
				<h2 id="greutati" class="font-semibold">Ce greutăți poți face</h2>
				<ul aria-labelledby="greutati" class="flex flex-col gap-1.5 text-muted-foreground">
					{#each lines as { load, name } (load)}
						<li>
							<span class="font-medium text-foreground">{name}:</span>
							{weightsText(load, bars.current, plates.current)}
						</li>
					{/each}
				</ul>
			</section>

			<section class="flex flex-col gap-2">
				<h2 class="font-semibold">Discuri</h2>
				{#if plates.current.length}
					<ul class="divide-y md:grid md:grid-cols-2 md:gap-x-8 md:divide-y-0">
						{#each plates.current as plate (plate.weightG)}
							<PlateRow
								{plate}
								onchange={(count: number) => setPlate({ weightG: plate.weightG, count })}
								onremove={() => removePlate(plate)}
							/>
						{/each}
					</ul>
				{:else}
					<p class="text-muted-foreground">Niciun disc.</p>
				{/if}
				{#if plates.current.length < MAX_PLATE_SIZES}
					<Button variant="secondary" class="self-start" onclick={() => (adding = true)}>
						<Plus data-icon="inline-start" aria-hidden="true" />Adaugă disc
					</Button>
				{:else}
					<p class="text-sm text-muted-foreground">
						Poți avea cel mult {MAX_PLATE_SIZES} feluri de discuri.
					</p>
				{/if}
			</section>

			<section class="flex flex-col gap-6">
				<h2 class="font-semibold">Bare</h2>
				{#each ownedBars as { id, name } (id)}
					<FieldSet class="min-w-0">
						<FieldLegend class="mb-3 font-medium text-muted-foreground">{name}</FieldLegend>
						<div class="grid items-start gap-3 md:grid-cols-2">
							<WeightField
								label="Greutate"
								placeholder="Necântărită"
								limits={LIMITS_G.bar}
								grams={bars.current[id].weightG}
								onchange={(weightG: number | null) => setBar(id, { weightG })}
							/>
							<WeightField
								label="Maximum pe fiecare capăt"
								placeholder="Fără limită"
								limits={LIMITS_G.perEnd}
								grams={bars.current[id].maxPerEndG}
								onchange={(maxPerEndG: number | null) => setBar(id, { maxPerEndG })}
							/>
						</div>
					</FieldSet>
				{/each}
			</section>
		</div>
	{/if}
</div>

<Drawer bind:open={adding} title="Adaugă disc">
	<AddPlate
		taken={plates.current.map((plate) => plate.weightG)}
		onadd={(weightG: number) => {
			adding = false;
			setPlate({ weightG, count: 2 });
		}}
	/>
</Drawer>
