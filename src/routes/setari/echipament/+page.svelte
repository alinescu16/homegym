<script lang="ts">
	import { Editable } from '#lib/client/editable.svelte.js';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import Switch from '#lib/components/ui/Switch.svelte';
	import type { Option } from '#lib/components/ui/types.js';
	import {
		EQUIPMENT_IDS,
		EQUIPMENT_LABELS,
		type Equipment,
		type EquipmentId,
		type Use
	} from '#lib/domain/equipment.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const USES: Option[] = [
		{ value: 'use', label: 'Folosesc' },
		{ value: 'rare', label: 'Rar' },
		{ value: 'never', label: 'Deloc' }
	];

	const equipment = new Editable<Equipment>(() => data.equipment);

	function change(id: EquipmentId, part: { owned: boolean } | { use: Use }) {
		const all = equipment.current;
		void equipment.change(
			{ ...all, [id]: { ...all[id], ...part } },
			'PATCH',
			`/api/equipment/${id}`,
			part
		);
	}
</script>

<svelte:head>
	<title>Echipament · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-4">
	<SubpageHeader title="Echipament" back="/setari" />
	<p class="text-pretty text-muted-foreground">
		Pornește ce ai acasă și alege cât de des vrei să folosești fiecare lucru.
	</p>
	<ul class="divide-y">
		{#each EQUIPMENT_IDS as id (id)}
			<li class={['py-1.5', equipment.current[id].owned && 'pb-4']}>
				<Switch
					label={EQUIPMENT_LABELS[id]}
					checked={equipment.current[id].owned}
					onchange={(next: boolean) => change(id, { owned: next })}
				/>
				{#if equipment.current[id].owned}
					<SegmentedControl
						label={`${EQUIPMENT_LABELS[id]}, cât de des`}
						labelHidden
						options={USES}
						value={equipment.current[id].use}
						onchange={(next: string) => change(id, { use: next as Use })}
					/>
				{/if}
			</li>
		{/each}
	</ul>
</div>
