<script lang="ts">
	import { goto } from '$app/navigation';
	import { PlanEditor } from '#lib/client/plan.svelte.js';
	import { save } from '#lib/client/save.js';
	import NameDialog from '#lib/components/app/plan/NameDialog.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import AlertDialog from '#lib/components/ui/AlertDialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Menu from '#lib/components/ui/Menu.svelte';
	import { countText } from '#lib/domain/format.js';
	import { copyItems, type Plan } from '#lib/domain/plan.js';
	import { planMinutes } from '#lib/domain/rules.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const editor = new PlanEditor(() => data);
	const isFree = $derived(editor.plan.items.length === 0);

	let chosen = $state.raw<Plan | null>(null);
	let naming = $state(false);
	let deleting = $state(false);
	let copying = false;

	function about({ items }: Plan): string {
		const known = items.flatMap((item) => {
			const exercise = data.library.find(({ id }) => id === item.exerciseId);
			return exercise ? [{ ...item, exercise }] : [];
		});
		return `${countText(items.length, 'exercițiu', 'exerciții')} · cam ${planMinutes(known)} min`;
	}

	async function use({ minutes, items }: Plan) {
		if (copying) return;
		copying = true;
		const copy = copyItems(items, () => crypto.randomUUID(), data.suggested);
		const stored = await editor.change((plan) => ({ ...plan, minutes, items: copy }));
		if (stored) await goto('/plan', { replace: true });
		copying = false;
	}

	function rename(name: string) {
		if (!chosen) return;
		const { id, minutes, items } = chosen;
		void save('PUT', `/api/plans/${id}`, { day: null, name, minutes, items });
	}
</script>

<svelte:head>
	<title>Favorite · HomeGym</title>
</svelte:head>

<div class="flex flex-col gap-4">
	<SubpageHeader title="Favorite" back="/plan" />

	{#if data.favourites.length}
		{#if !isFree}
			<p class="text-sm text-muted-foreground">Planul de azi are deja exerciții.</p>
		{/if}
		<ul aria-label="Favorite" class="divide-y">
			{#each data.favourites as favourite (favourite.id)}
				<li class="flex min-h-16 items-center gap-2 py-2">
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="font-medium wrap-break-word">{favourite.name}</span>
						<span class="text-sm text-muted-foreground">{about(favourite)}</span>
					</div>
					{#if isFree && favourite.items.length}
						<Button variant="outline" class="px-3 text-sm" onclick={() => void use(favourite)}>
							Folosește azi<span class="sr-only">{` ${favourite.name}`}</span>
						</Button>
					{/if}
					<Menu
						label={`Mai multe, ${favourite.name}`}
						items={[
							{ value: 'rename', label: 'Redenumește' },
							{ value: 'delete', label: 'Șterge' }
						]}
						onselect={(value: string) => {
							chosen = favourite;
							if (value === 'rename') naming = true;
							else deleting = true;
						}}
					/>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-lg">Nicio favorită încă.</p>
	{/if}
</div>

<NameDialog bind:open={naming} title="Redenumește" name={chosen?.name ?? ''} onsave={rename} />
<AlertDialog
	bind:open={deleting}
	title={`Ștergi favorita „${chosen?.name}”?`}
	confirmLabel="Șterge"
	destructive
	onconfirm={() => chosen && void save('DELETE', `/api/plans/${chosen.id}`)}
/>
