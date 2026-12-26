<script lang="ts">
	import { Field, FieldDescription, FieldLabel } from '@ui-sdk/svelte/field';
	import { Switch, SwitchThumb } from '@ui-sdk/svelte/switch';

	type Props = {
		label: string;
		description?: string;
		checked: boolean;
		disabled?: boolean;
		onchange?: (checked: boolean) => void;
	};

	let { label, description, checked = $bindable(), disabled = false, onchange }: Props = $props();
</script>

<Field class="flex items-center justify-between gap-4">
	<div class="flex min-w-0 flex-1 flex-col">
		<FieldLabel class="flex min-h-11 items-center text-base font-medium">{label}</FieldLabel>
		{#if description}
			<FieldDescription class="-mt-2 pb-2 text-sm text-pretty text-muted-foreground">
				{description}
			</FieldDescription>
		{/if}
	</div>
	<!-- The button is 44 px high; the track, drawn in ::before, is 28. -->
	<Switch
		{checked}
		{disabled}
		onCheckedChange={(next: boolean) => {
			checked = next;
			onchange?.(next);
		}}
		class="relative flex h-11 w-12 shrink-0 items-center rounded-full before:absolute before:inset-x-0 before:inset-y-2 before:rounded-full before:border before:border-input before:bg-card data-checked:before:border-foreground data-checked:before:bg-foreground data-disabled:opacity-50"
	>
		<SwitchThumb
			class="relative block size-5 translate-x-1 rounded-full bg-muted-foreground transition-transform duration-150 ease-out data-checked:translate-x-6 data-checked:bg-background"
		/>
	</Switch>
</Field>
