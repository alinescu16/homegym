<script lang="ts">
	import { flushSync } from 'svelte';
	import { Field, FieldDescription, FieldLabel } from '@ui-sdk/svelte/field';
	import {
		NumberInput,
		NumberInputControl,
		NumberInputDecrement,
		NumberInputGroup,
		NumberInputIncrement
	} from '@ui-sdk/svelte/number-input';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';

	type Props = {
		label: string;
		value: number | null;
		min?: number;
		max?: number;
		step?: number;
		unit?: string;
		/** The sentence that says what is wrong with a typed text; without it, the text is rounded into place. */
		check?: (text: string) => string | undefined;
		onchange?: (value: number | null) => void;
	};

	let { label, value = $bindable(), min, max, step = 1, unit, check, onchange }: Props = $props();

	/** The value before the typing that is under way. */
	let typing: { before: number | null } | undefined;
	let refused: { before: number | null } | undefined;
	let error = $state<string>();

	// These run before the input's own handlers, which turn 50 into the maximum.
	function type() {
		typing ??= { before: value };
	}

	function checkTyped(event: Event) {
		if (!typing || !(event.target instanceof HTMLInputElement)) return;
		error = check?.(event.target.value);
		refused = error === undefined ? undefined : typing;
		typing = undefined;
	}

	// A button steps before the input loses the focus: what was typed must be settled first.
	function settleTyped(event: PointerEvent) {
		const input = document.activeElement;
		if (!typing || event.target === input || !(input instanceof HTMLInputElement)) return;
		input.blur();
		flushSync();
	}

	function commit(next: number | null, typed: boolean) {
		if (typed && refused) {
			value = refused.before;
			return;
		}
		error = undefined;
		onchange?.(next);
	}

	const BUTTON =
		'flex size-11 shrink-0 items-center justify-center rounded-sm text-foreground -outline-offset-2 select-none hover:bg-muted data-disabled:opacity-50';
</script>

<Field class="flex flex-col gap-2">
	<FieldLabel class="w-fit text-sm font-medium">{label}</FieldLabel>
	<!-- While typing `value` follows; `onchange` waits for the end. -->
	<NumberInput
		bind:value
		{min}
		{max}
		{step}
		locale="ro"
		onValueCommit={(next, { reason }) => commit(next, reason.startsWith('input-'))}
	>
		<NumberInputGroup
			oninputcapture={type}
			onpointerdowncapture={settleTyped}
			onfocusoutcapture={checkTyped}
			onkeydowncapture={(event: KeyboardEvent) => {
				if (event.key === 'Enter' && !event.isComposing) checkTyped(event);
			}}
			class="flex w-full max-w-56 items-center rounded-sm border border-input bg-card outline-offset-2 outline-ring has-[input:focus-visible]:outline-2"
		>
			<NumberInputDecrement aria-label="Scade" class={BUTTON}>
				<Minus class="size-5" aria-hidden="true" />
			</NumberInputDecrement>
			<div class="relative min-w-0 flex-1 border-x">
				<NumberInputControl
					inputmode="decimal"
					autocomplete="off"
					class="h-11 w-full bg-transparent px-8 text-center text-base outline-none"
				/>
				{#if unit}
					<span
						class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
					>
						{unit}
					</span>
				{/if}
			</div>
			<NumberInputIncrement aria-label="Crește" class={BUTTON}>
				<Plus class="size-5" aria-hidden="true" />
			</NumberInputIncrement>
		</NumberInputGroup>
	</NumberInput>
	{#if error}
		<FieldDescription role="alert" class="text-sm text-destructive">{error}</FieldDescription>
	{/if}
</Field>
