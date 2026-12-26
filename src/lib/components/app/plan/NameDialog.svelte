<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import Dialog from '#lib/components/ui/Dialog.svelte';
	import TextField from '#lib/components/ui/TextField.svelte';
	import { MAX_NAME } from '#lib/domain/plan.js';

	type Props = {
		open: boolean;
		title: string;
		/** The name it has now. */
		name?: string;
		onsave: (name: string) => void;
	};

	let { open = $bindable(), title, name = '', onsave }: Props = $props();

	let text = $state('');
	let error = $state<string>();

	$effect.pre(() => {
		if (!open) return;
		text = name;
		error = undefined;
	});

	function submit() {
		const trimmed = text.trim();
		if (!trimmed) {
			error = 'Dă-i un nume.';
			return;
		}
		open = false;
		onsave(trimmed);
	}
</script>

<Dialog bind:open {title}>
	<TextField label="Nume" bind:value={text} {error} maxlength={MAX_NAME} onenter={submit} />
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Renunță</Button>
		<Button onclick={submit}>Salvează</Button>
	{/snippet}
</Dialog>
