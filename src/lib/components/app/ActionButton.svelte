<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import { Button, type ButtonSize, type ButtonVariant } from '#lib/components/ui/button/index.js';

	type Props = {
		/** What the button does now. After it changes, presses wait. */
		state: string;
		onpress: () => void;
		children: Snippet;
		variant?: ButtonVariant;
		size?: ButtonSize;
		class?: ClassValue;
		/** Presses wait from the start too: it takes the place of another button. */
		guarded?: boolean;
		'aria-label'?: string;
		'data-shell'?: string;
	};

	let {
		state,
		onpress,
		children,
		// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- ESLint can't see types exported by a .svelte file; svelte-check does.
		variant,
		// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- The same.
		size = 'lg',
		class: className,
		guarded = false,
		...rest
	}: Props = $props();

	const GUARD_MS = 700;
	let guardedUntil = -Infinity;
	let previous: string | undefined;

	const guard = () => {
		guardedUntil = performance.now() + GUARD_MS;
	};

	$effect.pre(() => {
		if (previous === undefined ? guarded : previous !== state) guard();
		previous = state;
	});

	function press(): void {
		if (performance.now() < guardedUntil) return;
		guard();
		onpress();
	}
</script>

<!-- Never disabled: that would drop the focus and flicker at every press. -->
<Button
	{...rest}
	{variant}
	{size}
	class={['w-full', className]}
	onclick={press}
	onkeydown={(event: KeyboardEvent) => {
		// Enter held down presses again and again.
		if (event.repeat) event.preventDefault();
	}}
>
	{@render children()}
</Button>
