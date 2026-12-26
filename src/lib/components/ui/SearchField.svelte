<script lang="ts">
	import { Input, InputClear, InputGroup } from '@ui-sdk/svelte/input';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';

	type Props = { label: string; value: string; placeholder?: string };

	let { label, value = $bindable(), placeholder }: Props = $props();
</script>

<InputGroup
	class="flex h-11 items-center rounded-sm border border-input bg-card outline-offset-2 outline-ring has-[input:focus-visible]:outline-2"
>
	<Search class="ml-3 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
	<Input
		type="search"
		bind:value
		{placeholder}
		aria-label={label}
		autocomplete="off"
		enterkeyhint="search"
		class="h-11 min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
	/>
	<InputClear
		aria-label="Șterge căutarea"
		class="flex size-11 shrink-0 items-center justify-center rounded-sm text-muted-foreground -outline-offset-2 hover:text-foreground"
	>
		<X class="size-5" aria-hidden="true" />
	</InputClear>
</InputGroup>
