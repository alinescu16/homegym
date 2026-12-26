<script lang="ts">
	import { isCurrent, type Tab } from './tabs.js';

	type Props = {
		items: Tab[];
		pathname: string;
		label?: string;
		/** With what the tab was left with. */
		addressOf?: (href: string) => string;
	};

	let { items, pathname, label = 'Principal', addressOf = (href) => href }: Props = $props();
</script>

<!-- A row on the phone, a column in the tablet's rail. -->
<nav aria-label={label}>
	<ul class="flex justify-center md:flex-col">
		{#each items as { href, label, icon: Icon } (href)}
			<li class="max-w-32 min-w-0 flex-1 md:max-w-none">
				<a
					href={addressOf(href)}
					aria-current={isCurrent(href, pathname) ? 'page' : undefined}
					class="group flex h-16 flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium text-muted-foreground -outline-offset-2 hover:text-foreground aria-[current=page]:text-foreground"
				>
					<span
						class="flex h-7 w-14 items-center justify-center rounded-full group-aria-[current=page]:bg-secondary"
					>
						<Icon class="size-5" aria-hidden="true" />
					</span>
					{label}
				</a>
			</li>
		{/each}
	</ul>
</nav>
