<script lang="ts">
	import {
		AlertDialog,
		AlertDialogBackdrop,
		AlertDialogClose,
		AlertDialogContent,
		AlertDialogDescription,
		AlertDialogTitle
	} from '@ui-sdk/svelte/alert-dialog';
	import { Button } from './button/index.js';

	type Props = {
		open: boolean;
		title: string;
		description?: string;
		confirmLabel: string;
		cancelLabel?: string;
		destructive?: boolean;
		onconfirm: () => void;
	};

	let {
		open = $bindable(),
		title,
		description,
		confirmLabel,
		cancelLabel = 'Renunță',
		destructive = false,
		onconfirm
	}: Props = $props();
</script>

<AlertDialog
	bind:open
	onOpenChange={(next, { returnValue }) => {
		if (!next && returnValue === 'confirm') onconfirm();
	}}
>
	<AlertDialogBackdrop
		class="fixed inset-0 bg-black/60 transition-opacity duration-180 data-ending-style:opacity-0 data-starting-style:opacity-0"
	/>
	<AlertDialogContent
		class="fixed inset-0 m-auto flex h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm flex-col gap-6 overflow-y-auto overscroll-contain rounded-lg border bg-popover p-4 text-popover-foreground transition-[opacity,scale] duration-180 ease-out outline-none data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0"
	>
		<div class="flex flex-col gap-2">
			<AlertDialogTitle class="text-lg font-semibold text-balance wrap-break-word">
				{title}
			</AlertDialogTitle>
			{#if description}
				<AlertDialogDescription class="text-base text-pretty text-muted-foreground">
					{description}
				</AlertDialogDescription>
			{/if}
		</div>
		<!-- Side by side while both labels fit, otherwise one under the other. -->
		<div class="flex flex-wrap gap-3 *:grow *:basis-0">
			<AlertDialogClose>
				{#snippet render({ props })}
					<Button {...props} variant="outline">{cancelLabel}</Button>
				{/snippet}
			</AlertDialogClose>
			<AlertDialogClose value="confirm">
				{#snippet render({ props })}
					<Button {...props} variant={destructive ? 'destructive' : 'default'}>
						{confirmLabel}
					</Button>
				{/snippet}
			</AlertDialogClose>
		</div>
	</AlertDialogContent>
</AlertDialog>
