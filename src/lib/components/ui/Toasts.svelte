<script lang="ts">
	import { Toast, ToastAction, ToastRegion, ToastTitle } from '@ui-sdk/svelte/toast';
	import { Button } from './button/index.js';

	/** `top`: below the first row of a page whose controls are at the bottom. */
	let { side = 'bottom' }: { side?: 'top' | 'bottom' } = $props();
</script>

<!-- Rendered once, in the root layout. Shown from anywhere with `toasts.ts`. -->
<div class="toasts">
	<ToastRegion
		aria-label="Notificări"
		{side}
		align="center"
		maxVisible={3}
		pauseOnWindowBlur={false}
	>
		{#snippet children(item)}
			<Toast>
				<div class="flex min-h-14 items-center gap-3 py-1.5 pr-1.5 pl-4">
					<ToastTitle class="min-w-0 flex-1 py-1.5 text-base wrap-break-word" />
					<ToastAction>
						{#snippet render({ props })}
							<Button {...props} variant="secondary">{item.action?.label}</Button>
						{/snippet}
					</ToastAction>
				</div>
			</Toast>
		{/snippet}
	</ToastRegion>
</div>

<style>
	.toasts :global {
		[data-slot='toast-region'] {
			position: fixed;
			inset: auto 0 calc(var(--covered-height) + 8px);
			width: min(100% - 2rem, 24rem);
			height: var(--toast-front-height);
			margin-inline: auto;
			translate: none;
			--away: 1;
		}

		/* Under the 60 px of the header, over the title of the set, which is only text. */
		[data-slot='toast-region'][data-side='top'] {
			inset: calc(env(safe-area-inset-top) + 62px) 0 auto;
			--away: -1;
		}

		/* Beside a sheet at the right, not over its controls. */
		:root:has([data-slot='drawer-content'][data-side='right']) & [data-slot='toast-region'] {
			width: min(100% - 26.25rem - 2rem, 24rem);
			margin-inline: 1rem auto;
		}

		[data-side='top'] [data-slot='toast'] {
			inset-block: 0 auto;
		}

		/* Above a sheet from the bottom, whose controls it would cover. */
		:root:has([data-slot='drawer-content'][data-side='bottom']) & {
			[data-slot='toast-region'] {
				inset: calc(env(safe-area-inset-top) + 8px) 0 auto;
				--away: -1;
			}

			[data-slot='toast'] {
				inset-block: 0 auto;
			}
		}

		[data-slot='toast-region'][data-expanded] {
			height: calc(var(--toast-stack-height) + (var(--toast-count) - 1) * 8px);
		}

		[data-slot='toast'] {
			/* The older ones lie behind, away from the edge. */
			--y: calc(var(--toast-index) * -8px * var(--away));
			position: absolute;
			inset-inline: 0;
			bottom: 0;
			z-index: calc(100 - var(--toast-index));
			overflow: hidden;
			height: var(--toast-height);
			border: 1px solid var(--input);
			border-radius: var(--radius-lg, 12px);
			background: var(--popover);
			color: var(--popover-foreground);
			translate: var(--toast-swipe-x, 0px) calc(var(--y) + var(--toast-swipe-y, 0px));
			scale: calc(1 - var(--toast-index) * 0.05);
			transition: 180ms ease-out;
			transition-property: translate, scale, opacity;
			user-select: none;
		}

		[data-slot='toast'][data-type='error'] {
			border-color: var(--destructive);
		}

		[data-slot='toast']:not([data-front], [data-expanded]) {
			height: var(--toast-front-height);
		}

		[data-slot='toast'][data-expanded] {
			--y: calc(-1 * var(--away) * (var(--toast-offset) + var(--toast-index) * 8px));
			scale: 1;
		}

		[data-slot='toast'][data-starting-style],
		[data-slot='toast'][data-swiping] {
			transition: none;
		}

		[data-slot='toast'][data-starting-style][data-front] {
			--y: calc(100% * var(--away));
		}

		[data-slot='toast']:is([data-starting-style], [data-ending-style]) {
			opacity: 0;
		}

		/* One that fades out takes nothing back any more: only the button of a newer one is there. */
		[data-slot='toast'][data-ending-style] button {
			visibility: hidden;
			transition: none;
		}
	}
</style>
