<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Warning, WarningId } from '#lib/domain/rules.js';

	type Props = {
		warnings: Warning[];
		/** For those that can be put away. */
		ondismiss?: Partial<Record<WarningId, () => void>>;
	};

	let { warnings, ondismiss }: Props = $props();
</script>

{#if warnings.length}
	<ul class="flex flex-col gap-2 text-sm">
		{#each warnings as { id, text } (`${id} ${text}`)}
			<li class="flex gap-2">
				<TriangleAlert class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				<span class="min-w-0 flex-1 text-pretty wrap-break-word">{text}</span>
				{#if ondismiss?.[id]}
					<Button
						variant="ghost"
						size="icon"
						class="-my-3 -mr-3 shrink-0 text-muted-foreground"
						aria-label="Ascunde sfatul"
						onclick={ondismiss[id]}
					>
						<X aria-hidden="true" />
					</Button>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
