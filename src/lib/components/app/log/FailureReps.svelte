<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { Button } from '#lib/components/ui/button/index.js';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import type { Option } from '#lib/components/ui/types.js';
	import Wheel from '#lib/components/ui/Wheel.svelte';
	import { FAILURE, NO_REPS, REPS_OPTIONS } from '#lib/domain/logging.js';

	type Props = { value: number | null; onchange: (reps: number | null) => void };

	let { value, onchange }: Props = $props();

	const QUESTION = 'Câte ai reușit?';
	const NONE: Option = { value: NO_REPS, label: '—' };
	const OPTIONS = [NONE, ...REPS_OPTIONS.filter((option) => option.value !== FAILURE)];

	let open = $state(false);
</script>

<!-- A row, not a wheel: one more wheel would catch the finger that scrolls the page. -->
<button
	type="button"
	aria-haspopup="dialog"
	class="mx-auto flex h-11 w-full max-w-lg items-center gap-3 rounded-sm bg-card px-4 text-left -outline-offset-2 hover:bg-muted/50 active:bg-muted"
	onclick={() => (open = true)}
>
	<span class="min-w-0 flex-1 text-sm font-medium">{QUESTION}</span>
	<span class="font-medium">{value ?? '—'}</span>
	<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
</button>

<Drawer bind:open title={QUESTION}>
	<!-- Turning a wheel must not pull the sheet down. -->
	<div data-drawer-no-drag>
		<Wheel
			label="Repetări reușite"
			options={OPTIONS}
			value={value === null ? NO_REPS : String(value)}
			onchange={(next: string) => onchange(next === NO_REPS ? null : Number(next))}
		/>
	</div>
	{#snippet footer()}
		<Button size="lg" onclick={() => (open = false)}>Gata</Button>
	{/snippet}
</Drawer>
