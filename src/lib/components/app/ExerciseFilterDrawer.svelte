<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import Select from '#lib/components/ui/Select.svelte';
	import Switch from '#lib/components/ui/Switch.svelte';
	import type { Option } from '#lib/components/ui/types.js';
	import { EQUIPMENT_IDS, EQUIPMENT_LABELS } from '#lib/domain/equipment.js';
	import {
		LEVEL_LABELS,
		LEVELS,
		MUSCLE_LABELS,
		MUSCLES,
		type ExerciseSummary
	} from '#lib/domain/exercise.js';
	import type { ExerciseFilters } from '#lib/domain/exercise-filters.js';
	import { countText } from '#lib/domain/format.js';

	type Props = {
		open: boolean;
		exercises: ExerciseSummary[];
		filters: ExerciseFilters;
		/** How many exercises pass the filters. */
		count: number;
		hiddenCount: number;
		onchange: (part: Partial<ExerciseFilters>) => void;
	};

	let { open = $bindable(), exercises, filters, count, hiddenCount, onchange }: Props = $props();

	const ALL: Option = { value: 'all', label: 'Toate' };
	const MUSCLE_OPTIONS = [ALL, ...MUSCLES.map((value) => ({ value, label: MUSCLE_LABELS[value] }))];
	const LEVEL_OPTIONS = [
		ALL,
		...LEVELS.map((level) => ({ value: String(level), label: LEVEL_LABELS[level] }))
	];
	const gearOptions = $derived([
		ALL,
		{ value: 'none', label: 'Fără echipament' },
		...EQUIPMENT_IDS.filter((id) => exercises.some(({ gear }) => gear.includes(id))).map(
			(value) => ({ value, label: EQUIPMENT_LABELS[value] })
		)
	]);

	const orNull = <T,>(value: string) => (value === ALL.value ? null : (value as T));
</script>

<Drawer bind:open title="Filtre">
	<div class="flex flex-col gap-4">
		<Select
			label="Mușchi"
			options={MUSCLE_OPTIONS}
			value={filters.muscle ?? ALL.value}
			onchange={(value: string) => onchange({ muscle: orNull(value) })}
		/>
		<Select
			label="Echipament"
			options={gearOptions}
			value={filters.gear ?? ALL.value}
			onchange={(value: string) => onchange({ gear: orNull(value) })}
		/>
		<SegmentedControl
			label="Dificultate"
			options={LEVEL_OPTIONS}
			value={String(filters.level ?? ALL.value)}
			onchange={(value: string) =>
				onchange({ level: LEVELS.find((level) => String(level) === value) ?? null })}
		/>
		<div class="divide-y">
			<Switch
				label="Doar ce pot face"
				checked={filters.doableOnly}
				onchange={(doableOnly: boolean) => onchange({ doableOnly })}
			/>
			<Switch
				label={`Ascunse (${hiddenCount})`}
				checked={filters.hiddenOnly}
				onchange={(hiddenOnly: boolean) => onchange({ hiddenOnly })}
			/>
		</div>
	</div>
	{#snippet footer()}
		<Button onclick={() => (open = false)}>
			Arată {countText(count, 'exercițiu', 'exerciții')}
		</Button>
	{/snippet}
</Drawer>
