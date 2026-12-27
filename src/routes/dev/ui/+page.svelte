<script lang="ts">
	import type { Snippet } from 'svelte';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChartLine from '@lucide/svelte/icons/chart-line';
	import Dumbbell from '@lucide/svelte/icons/dumbbell';
	import Play from '@lucide/svelte/icons/play';
	import Plus from '@lucide/svelte/icons/plus';
	import Settings from '@lucide/svelte/icons/settings';
	import { now } from '#lib/client/clock.js';
	import { log } from '#lib/client/log.svelte.js';
	import HistoryCalendar from '#lib/components/app/HistoryCalendar.svelte';
	import AdviceCard from '#lib/components/app/AdviceCard.svelte';
	import ActionButton from '#lib/components/app/ActionButton.svelte';
	import ExerciseList from '#lib/components/app/ExerciseList.svelte';
	import ExerciseMedia from '#lib/components/app/ExerciseMedia.svelte';
	import LineChart from '#lib/components/app/LineChart.svelte';
	import MuscleBars from '#lib/components/app/MuscleBars.svelte';
	import SubpageHeader from '#lib/components/app/SubpageHeader.svelte';
	import TabBar from '#lib/components/app/TabBar.svelte';
	import WarningList from '#lib/components/app/WarningList.svelte';
	import WeekNumbers from '#lib/components/app/WeekNumbers.svelte';
	import type { Tab } from '#lib/components/app/tabs.js';
	import AlertDialog from '#lib/components/ui/AlertDialog.svelte';
	import { Badge, type BadgeVariant } from '#lib/components/ui/badge/index.js';
	import { Button, type ButtonVariant } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import Clock from '#lib/components/ui/Clock.svelte';
	import DateTimeField from '#lib/components/ui/DateTimeField.svelte';
	import Dialog from '#lib/components/ui/Dialog.svelte';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import DurationWheels from '#lib/components/ui/DurationWheels.svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import Menu from '#lib/components/ui/Menu.svelte';
	import NumberStepper from '#lib/components/ui/NumberStepper.svelte';
	import SearchField from '#lib/components/ui/SearchField.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import Select from '#lib/components/ui/Select.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import TextField from '#lib/components/ui/TextField.svelte';
	import Switch from '#lib/components/ui/Switch.svelte';
	import { showError, showToast, showUndo } from '#lib/components/ui/toasts.js';
	import type { Option } from '#lib/components/ui/types.js';
	import Wheel from '#lib/components/ui/Wheel.svelte';
	import type { Advice } from '#lib/domain/advice.js';
	import { DEFAULT_FILTERS } from '#lib/domain/exercise-filters.js';
	import { formatKg } from '#lib/domain/format.js';
	import type { Load } from '#lib/domain/plates.js';
	import type { DaySummary } from '#lib/domain/day-summary.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const SURFACES = [
		{ name: 'background', class: 'bg-background text-foreground' },
		{ name: 'card', class: 'bg-card text-card-foreground' },
		{ name: 'popover', class: 'bg-popover text-popover-foreground' },
		{ name: 'muted', class: 'bg-muted text-muted-foreground' },
		{ name: 'secondary', class: 'bg-secondary text-secondary-foreground' },
		{ name: 'accent', class: 'bg-accent text-accent-foreground' },
		{ name: 'primary', class: 'bg-primary text-primary-foreground' }
	];
	const TEXTS = [
		{ name: 'foreground', class: 'text-foreground' },
		{ name: 'muted-foreground', class: 'text-muted-foreground' },
		{ name: 'primary', class: 'text-primary' },
		{ name: 'destructive', class: 'text-destructive' },
		{ name: 'rest', class: 'text-rest' }
	];
	const EDGES = [
		{ name: 'border', class: 'border-border' },
		{ name: 'input', class: 'border-input' },
		{ name: 'ring', class: 'border-2 border-ring' }
	];
	const SCALE = [
		{ name: 'clock', size: 56, class: 'text-clock font-semibold' },
		{ name: 'xl', size: 28, class: 'text-xl font-semibold' },
		{ name: 'lg', size: 20, class: 'text-lg font-semibold' },
		{ name: 'base', size: 16, class: 'text-base' },
		{ name: 'sm', size: 14, class: 'text-sm' },
		{ name: 'xs', size: 12, class: 'text-xs' }
	];
	const BUTTONS: ButtonVariant[] = [
		'default',
		'secondary',
		'outline',
		'ghost',
		'destructive',
		'link'
	];
	const BADGES: BadgeVariant[] = [
		'default',
		'secondary',
		'outline',
		'ghost',
		'destructive',
		'link'
	];
	/** What a destructive button or badge can stand on. */
	const UNDER_DESTRUCTIVE = [
		{ name: 'background', class: 'bg-background' },
		{ name: 'card', class: 'bg-card' },
		{ name: 'popover', class: 'bg-popover' }
	];
	const BAR_COUNTED: Record<Load, boolean> = {
		barbell: true,
		zbar: true,
		landmine: true,
		dumbbell_pair: false,
		dumbbell_single: false,
		plate: true,
		neckstrap: true,
		wristroller: true,
		none: true
	};
	const REVIEW: Advice = {
		id: 'review',
		kind: 'review',
		day: '2026-11-25',
		createdAt: 0,
		finishedAt: 1,
		status: 'ok',
		source: 'claude',
		minutes: null,
		verdict: 'E o sesiune bună, dar îi lipsește ceva pentru coapse.',
		error: null,
		items: [
			{
				id: 'swap',
				action: 'swap',
				exerciseId: 'plank',
				withExerciseId: 'goblet',
				sets: 3,
				targetLow: 8,
				targetHigh: 12,
				weightG: 20_000,
				reason: 'Coapsele au doar două seturi săptămâna asta.',
				status: 'open'
			}
		]
	};
	/** One of each kind: two cards with the same name would be one landmark too many. */
	const ADVICE: Advice[] = [
		{
			...REVIEW,
			id: 'session',
			kind: 'session',
			minutes: 20,
			status: 'pending',
			source: null,
			verdict: null,
			items: []
		},
		REVIEW
	];
	const LINE = [
		{ day: '2026-10-01', value: 40_000 },
		{ day: '2026-10-20', value: 42_500 },
		{ day: '2026-12-25', value: 65_000 }
	];
	const DAYS: Record<string, DaySummary> = {
		'2026-11-22': { day: '2026-11-22', sets: 3, minutes: 6, kind: 'active' },
		'2026-11-25': { day: '2026-11-25', sets: 9, minutes: 41, kind: 'full' }
	};
	let calendarMonth = $state('2026-11');
	let openedDay = $state('nicio zi');

	const TABS: Tab[] = [
		{ href: '/', label: 'Azi', icon: CalendarDays },
		{ href: '/exercitii', label: 'Exerciții', icon: Dumbbell },
		{ href: '/progres', label: 'Progres', icon: ChartLine },
		{ href: '/setari', label: 'Setări', icon: Settings }
	];
	const GROUPS: Option[] = [
		{ value: 'chest', label: 'Piept' },
		{ value: 'back', label: 'Spate', hint: '24 de exerciții' },
		{ value: 'legs', label: 'Picioare', hint: '31 de exerciții' },
		{ value: 'core', label: 'Abdomen' }
	];
	const PERIODS: Option[] = [
		{ value: 'week', label: 'Săptămână' },
		{ value: 'month', label: 'Lună' },
		{ value: 'year', label: 'An' }
	];

	const REPS: Option[] = [
		{ value: 'failure', label: 'to failure' },
		...Array.from({ length: 40 }, (_, index) => String(index + 1)).map((value) => ({
			value,
			label: value
		}))
	];
	const weights = (grams: number[]): Option[] =>
		grams.map((g) => ({
			value: String(g),
			label: formatKg(g),
			hint: g < 15_000 ? 'fără bară' : undefined
		}));
	const WEIGHTS = weights([
		7500, 12_500, 15_000, 20_000, 25_000, 30_000, 35_000, 40_000, 42_500, 45_000, 50_000, 55_000,
		105_000
	]);
	const FEWER_WEIGHTS = weights([7500, 15_000, 25_000, 35_000, 45_000, 55_000]);
	const opened = Date.now();

	let reps = $state('12');
	let repsChanges = $state(0);
	let load = $state('40000');
	let loadChanges = $state(0);
	let fewerWeights = $state(false);
	let running = $state(false);
	let presses = $state(0);

	let dialogOpen = $state(false);
	let alertOpen = $state(false);
	let confirmed = $state(0);
	let drawerOpen = $state(false);
	let muscle = $state<string | null>(null);
	let muscleChanges = $state(0);
	let sound = $state(false);
	let soundChanges = $state(0);
	let period = $state('month');
	let periodChanges = $state(0);
	let query = $state('');
	let weight = $state<number | null>(7.5);
	let weightChanges = $state(0);
	let typed = $state('7,5');
	let typedLog = $state<string[]>([]);
	let menuLog = $state<string[]>([]);
	let undoLog = $state<string[]>([]);
	let pickFilters = $state.raw(DEFAULT_FILTERS);
	let picked = $state<string[]>([]);
	let multiFilters = $state.raw(DEFAULT_FILTERS);
	let selected = $state<string[]>([]);

	const journal = $derived(log.view([data.open]));

	function newEntry() {
		const [at, id] = [now(), crypto.randomUUID()];
		log.writeEntry(
			id,
			{
				exerciseId: 'pushup',
				exerciseName: 'Push-up',
				logType: 'reps',
				load: 'none',
				barCounted: true,
				startedAt: at,
				createdAt: at
			},
			at
		);
		log.writeSet(crypto.randomUUID(), { entryId: id, startedAt: at, createdAt: at, reps: 1 }, at);
	}
	function oneMore() {
		const set = log.open?.sets.at(-1);
		if (set) log.writeSet(set.id, { reps: (set.reps ?? 0) + 1 });
	}
	function removeSet() {
		const set = log.open?.sets.at(-1);
		if (set) log.remove('set', set.id, 'Set șters');
	}
</script>

<svelte:head>
	<title>Componente · HomeGym</title>
</svelte:head>

{#snippet current(name: string, value: string)}
	<p class="text-sm text-muted-foreground">
		Valoare: <span data-testid={`${name}-value`}>{value}</span>
	</p>
{/snippet}

{#snippet section(title: string, content: Snippet)}
	<section class="flex flex-col gap-4 border-t pt-6">
		<h2 class="text-lg font-semibold">{title}</h2>
		{@render content()}
	</section>
{/snippet}

<div class="flex flex-col gap-10">
	<SubpageHeader title="Componente" back="/" />

	{@render section('Jurnal', journalSection)}
	{@render section('Wheel', wheel)}
	{@render section('DurationWheels', durationWheels)}
	{@render section('Clock', clock)}
	{@render section('ActionButton', actionButton)}
	{@render section('Culori', colours)}
	{@render section('Text', text)}
	{@render section('Button', button)}
	{@render section('Destructive', destructive)}
	{@render section('Card', card)}
	{@render section('Badge', badge)}
	{@render section('Empty', empty)}
	{@render section('Skeleton', skeleton)}
	{@render section('Dialog', dialog)}
	{@render section('AlertDialog', alertDialog)}
	{@render section('Drawer', drawer)}
	{@render section('Menu', menu)}
	{@render section('Select', select)}
	{@render section('Switch', switches)}
	{@render section('SegmentedControl', segmentedControl)}
	{@render section('SearchField', searchField)}
	{@render section('TextField', textField)}
	{@render section('Calendar', calendar)}
	{@render section('DateTimeField', dateTimeField)}
	{@render section('NumberStepper', numberStepper)}
	{@render section('Toasts', toasts)}
	{@render section('ExerciseList', exerciseList)}
	{@render section('ExerciseMedia', exerciseMedia)}
	{@render section('TabBar', tabBar)}
	{@render section('SubpageHeader', subpageHeader)}
	{@render section('WarningList', warningList)}
	{@render section('AdviceCard', adviceCard)}
	{@render section('WeekNumbers', weekNumbers)}
	{@render section('MuscleBars', muscleBars)}
	{@render section('LineChart', lineChart)}
</div>

{#snippet journalSection()}
	<div class="flex flex-wrap gap-3">
		<Button variant="outline" onclick={newEntry}>Exercițiu nou</Button>
		<Button variant="outline" onclick={oneMore}>Încă o repetare</Button>
		<Button variant="outline" onclick={removeSet}>Șterge setul</Button>
	</div>
	<p class="text-sm text-muted-foreground">
		Citit: <span data-testid="log-ready">{log.ready}</span>, așteaptă
		<span data-testid="log-waiting">{log.waitingSets}</span>
	</p>
	<pre data-testid="log-entries" class="max-h-60 overflow-auto text-xs">{JSON.stringify(
			journal,
			null,
			1
		)}</pre>
{/snippet}

{#snippet wheel()}
	<div class="grid grid-cols-2">
		<Wheel label="Repetări" options={REPS} bind:value={reps} onchange={() => (repsChanges += 1)} />
		<Wheel
			label="Greutate"
			options={fewerWeights ? FEWER_WEIGHTS : WEIGHTS}
			bind:value={load}
			onchange={() => (loadChanges += 1)}
		/>
	</div>
	<div class="flex flex-wrap gap-3">
		<Button variant="outline" onclick={() => (reps = '12')}>Pune 12</Button>
		<Button variant="outline" onclick={() => (fewerWeights = !fewerWeights)}>
			Schimbă discurile
		</Button>
	</div>
	<p class="text-sm text-muted-foreground">
		Repetări <span data-testid="reps-value">{reps}</span>, schimbări
		<span data-testid="reps-changes">{repsChanges}</span>. Grame
		<span data-testid="weight-value">{load}</span>, schimbări
		<span data-testid="weight-changes">{loadChanges}</span>.
	</p>
{/snippet}

{#snippet durationWheels()}
	<DurationWheels label="Durata" unit="seconds" valueMs={37_000} />
	<DurationWheels label="Durata plimbării" unit="minutes" valueMs={20 * 60_000} />
{/snippet}

{#snippet clock()}
	<div data-testid="clock" class="grid grid-cols-2">
		<Clock since={opened - 35_000} kind="set" />
		<Clock since={opened - 95_000} kind="rest" />
	</div>
	<div data-testid="clock-small" class="grid grid-cols-2">
		<Clock since={opened - 35_000} kind="set" size="sm" />
		<Clock since={opened - 95_000} kind="rest" size="sm" />
	</div>
{/snippet}

{#snippet actionButton()}
	<div data-testid="action-button">
		<ActionButton
			state={running ? 'stop' : 'start'}
			onpress={() => {
				presses += 1;
				running = !running;
			}}
		>
			{running ? 'Stop' : 'Start'}
		</ActionButton>
	</div>
	<Button variant="outline" class="self-start" onclick={() => (running = !running)}>
		Schimbă din afară
	</Button>
	{@render current('action-button', String(presses))}
{/snippet}

{#snippet colours()}
	<ul class="grid grid-cols-2 gap-2 md:grid-cols-4">
		{#each SURFACES as surface (surface.name)}
			<li class={['flex h-16 items-end rounded-lg border p-3 text-sm', surface.class]}>
				{surface.name}
			</li>
		{/each}
	</ul>
	<ul class="flex flex-wrap gap-x-6 gap-y-2">
		{#each TEXTS as { name, class: className } (name)}
			<li class={className}>{name}</li>
		{/each}
	</ul>
	<ul class="grid grid-cols-3 gap-2">
		{#each EDGES as edge (edge.name)}
			<li class={['flex h-11 items-center rounded-md border px-3 text-sm', edge.class]}>
				{edge.name}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet text()}
	<dl class="grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-3">
		{#each SCALE as { name, size, class: className } (name)}
			<dt class="text-sm text-muted-foreground">{name}, {size} px</dt>
			<dd class={className}>3 × 12 cu 40 kg</dd>
		{/each}
		<dt class="text-sm text-muted-foreground">Diacritice</dt>
		<dd data-testid="letters">ș ț ă â î Ș Ț Ă Â Î</dd>
		<dt class="text-sm text-muted-foreground">Cifre</dt>
		<dd>1:11:11<br />8:08:08</dd>
	</dl>
{/snippet}

{#snippet button()}
	{#each BUTTONS as variant (variant)}
		<div class="flex flex-col gap-2">
			<h3 class="text-sm text-muted-foreground">{variant}</h3>
			<div class="flex flex-wrap items-center gap-3">
				<Button {variant}>Salvează</Button>
				<Button {variant}><Plus data-icon="inline-start" aria-hidden="true" />Adaugă</Button>
				<Button {variant} disabled>Oprit</Button>
				<Button {variant} size="icon" aria-label={`Adaugă, ${variant}`}>
					<Plus aria-hidden="true" />
				</Button>
			</div>
		</div>
	{/each}
	<div class="flex flex-col gap-2">
		<h3 class="text-sm text-muted-foreground">lg</h3>
		<Button size="lg" class="w-full">
			<Play data-icon="inline-start" aria-hidden="true" />Start
		</Button>
		<Button size="lg" variant="secondary" class="w-full">Gata exercițiul</Button>
		<Button size="lg" class="w-full" disabled>Oprit</Button>
	</div>
	<div class="flex flex-col gap-2">
		<h3 class="text-sm text-muted-foreground">Link</h3>
		<div class="flex flex-wrap gap-3">
			<Button href="/" variant="outline">Azi</Button>
			<Button href="/" variant="outline" disabled>Oprit</Button>
		</div>
	</div>
{/snippet}

{#snippet destructive()}
	<ul class="grid gap-3 md:grid-cols-3">
		{#each UNDER_DESTRUCTIVE as { name, class: className } (name)}
			<li
				data-testid={`destructive-${name}`}
				class={['flex flex-col items-start gap-3 rounded-lg border p-4', className]}
			>
				<span class="text-sm text-muted-foreground">{name}</span>
				<Button variant="destructive">Șterge</Button>
				<div class="flex gap-3">
					<Badge variant="destructive">Lipsește</Badge>
					<Badge variant="destructive" href="/">Legătură</Badge>
				</div>
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet card()}
	<div class="grid gap-4 md:grid-cols-2">
		<Card.Root>
			<Card.Header>
				<Card.Title>Goblet squat</Card.Title>
				<Card.Description>3 seturi, ultimul la 16:02</Card.Description>
				<Card.Action><Badge variant="secondary">Picioare</Badge></Card.Action>
			</Card.Header>
			<Card.Content>12, 12 și 10 repetări cu 20 kg</Card.Content>
			<Card.Footer><Button variant="outline">Deschide</Button></Card.Footer>
		</Card.Root>
		<Card.Root size="sm" class="self-start">
			<Card.Header>
				<Card.Title>Push-up</Card.Title>
				<Card.Description>Mărimea sm, fără subsol</Card.Description>
			</Card.Header>
			<Card.Content>2 × 15 repetări</Card.Content>
		</Card.Root>
	</div>
{/snippet}

{#snippet badge()}
	<div class="flex flex-wrap items-center gap-3">
		{#each BADGES as variant (variant)}
			<Badge {variant}>{variant}</Badge>
		{/each}
		<Badge variant="secondary"><Dumbbell data-icon="inline-start" aria-hidden="true" />20 kg</Badge>
	</div>
{/snippet}

{#snippet empty()}
	<Empty.Root class="border">
		<Empty.Header>
			<Empty.Media variant="icon"><Dumbbell aria-hidden="true" /></Empty.Media>
			<Empty.Title>Niciun set azi</Empty.Title>
			<Empty.Description>Primul set pe care îl faci apare aici.</Empty.Description>
		</Empty.Header>
		<Empty.Content><Button variant="secondary">Alege un exercițiu</Button></Empty.Content>
	</Empty.Root>
	<Empty.Root class="border">
		<Empty.Header>
			<Empty.Title>Niciun rezultat</Empty.Title>
			<Empty.Description>Doar text, fără imagine și fără buton.</Empty.Description>
		</Empty.Header>
	</Empty.Root>
{/snippet}

{#snippet skeleton()}
	<div class="flex items-center gap-4" aria-hidden="true">
		<Skeleton class="size-11" />
		<div class="flex flex-1 flex-col gap-2">
			<Skeleton class="h-4 w-2/3" />
			<Skeleton class="h-4 w-1/3" />
		</div>
	</div>
{/snippet}

{#snippet dialog()}
	<Button variant="outline" class="self-start" onclick={() => (dialogOpen = true)}>
		Deschide Dialog
	</Button>
	{@render current('dialog', dialogOpen ? 'deschis' : 'închis')}
	<Dialog
		bind:open={dialogOpen}
		title="Pauza dintre seturi"
		description="Se aplică de la următorul set."
	>
		<NumberStepper label="Durata" min={0} max={600} step={15} unit="s" value={90} />
		{#snippet footer()}
			<Button onclick={() => (dialogOpen = false)}>Salvează</Button>
		{/snippet}
	</Dialog>
{/snippet}

{#snippet alertDialog()}
	<Button variant="outline" class="self-start" onclick={() => (alertOpen = true)}>
		Deschide AlertDialog
	</Button>
	{@render current('alert-dialog', String(confirmed))}
	<AlertDialog
		bind:open={alertOpen}
		title="Ștergi setul 3?"
		description="12 repetări cu 40 kg dispar din istoric."
		confirmLabel="Șterge"
		destructive
		onconfirm={() => (confirmed += 1)}
	/>
{/snippet}

{#snippet drawer()}
	<Button variant="outline" class="self-start" onclick={() => (drawerOpen = true)}>
		Deschide Drawer
	</Button>
	{@render current('drawer', drawerOpen ? 'deschis' : 'închis')}
	<Drawer bind:open={drawerOpen} title="Filtre" description="Restrâng lista de exerciții.">
		<div class="divide-y">
			{#each { length: 30 }, index}
				<Switch label={`Filtrul ${index + 1}`} checked={index === 0} />
			{/each}
		</div>
		{#snippet footer()}
			<Button onclick={() => (drawerOpen = false)}>Arată rezultatele</Button>
		{/snippet}
	</Drawer>
{/snippet}

{#snippet menu()}
	<Menu
		label="Mai multe"
		items={[
			{ value: 'edit', label: 'Corectează' },
			{ value: 'delete', label: 'Șterge' }
		]}
		onselect={(value: string) => menuLog.push(value)}
	/>
	{@render current('menu', menuLog.join(', ') || 'gol')}
{/snippet}

{#snippet select()}
	<div class="grid gap-4 md:grid-cols-2">
		<Select
			label="Grupă"
			options={GROUPS}
			placeholder="Alege o grupă"
			bind:value={muscle}
			onchange={() => (muscleChanges += 1)}
		/>
		<Select label="Grupă, oprit" options={GROUPS} value="chest" disabled />
	</div>
	{@render current('select', `${muscle ?? 'nimic'}, ${muscleChanges} schimbări`)}
{/snippet}

{#snippet switches()}
	<div class="divide-y">
		<Switch
			label="Sunet la final"
			description="Un semnal scurt când se termină pauza."
			bind:checked={sound}
			onchange={() => (soundChanges += 1)}
		/>
		<Switch label="Ecran aprins" checked />
		<Switch label="Vibrație" checked={false} disabled />
	</div>
	{@render current('switch', `${sound ? 'pornit' : 'oprit'}, ${soundChanges} schimbări`)}
{/snippet}

{#snippet segmentedControl()}
	<SegmentedControl
		label="Perioadă"
		options={PERIODS}
		bind:value={period}
		onchange={() => (periodChanges += 1)}
	/>
	{@render current('segmented-control', `${period}, ${periodChanges} schimbări`)}
{/snippet}

{#snippet searchField()}
	<SearchField label="Caută un exercițiu" placeholder="Caută un exercițiu…" bind:value={query} />
	{@render current('search-field', query || 'gol')}
{/snippet}

{#snippet textField()}
	<TextField
		label="Greutatea unui disc"
		unit="kg"
		inputmode="decimal"
		placeholder="Necântărit"
		bind:value={typed}
		oncommit={(text) => typedLog.push(`commit ${text}`)}
		onenter={() => typedLog.push('enter')}
	/>
	<TextField
		label="Greutatea unui disc, greșită"
		unit="kg"
		value="60"
		error="Scrie o greutate între 0,1 și 50 kg."
	/>
	<TextField label="Notă" multiline value="Pe mai multe rânduri." />
	{@render current('text-field', typedLog.join(', ') || 'gol')}
{/snippet}

{#snippet calendar()}
	<div class="max-w-lg">
		<HistoryCalendar
			month={calendarMonth}
			firstMonth="2026-10"
			days={DAYS}
			today="2026-11-26"
			onmonth={(month: string) => (calendarMonth = month)}
			onday={(day: string) => (openedDay = day)}
		/>
	</div>
	{@render current('calendar', openedDay)}
{/snippet}

{#snippet dateTimeField()}
	<DateTimeField label="Când" valueMs={opened - 3_600_000} tz={data.tz} maxMs={opened} />
{/snippet}

{#snippet numberStepper()}
	<NumberStepper
		label="Greutatea barei"
		min={0}
		max={50}
		step={0.1}
		unit="kg"
		bind:value={weight}
		onchange={() => (weightChanges += 1)}
	/>
	<NumberStepper label="Discuri de 10 kg" min={0} max={20} value={4} />
	{@render current('number-stepper', `${weight ?? 'gol'}, ${weightChanges} schimbări`)}
{/snippet}

{#snippet toasts()}
	<div class="flex flex-wrap gap-3">
		<Button
			variant="outline"
			onclick={() =>
				showUndo({
					message: 'Set șters',
					onundo: () => undoLog.push('undo'),
					onexpire: () => undoLog.push('expire')
				})}
		>
			Arată cu anulare
		</Button>
		<Button variant="outline" onclick={() => showToast('Salvat')}>Arată un mesaj</Button>
		<Button variant="outline" onclick={() => showError('Nu s-a putut salva.')}>
			Arată o eroare
		</Button>
	</div>
	{@render current('toasts', undoLog.join(', ') || 'gol')}
{/snippet}

{#snippet exerciseList()}
	<div data-testid="exercise-pick">
		<ExerciseList
			exercises={data.library}
			mode="pick"
			bind:filters={pickFilters}
			onpick={({ id }: { id: string }) => picked.push(id)}
		/>
	</div>
	{@render current('exercise-pick', picked.join(', ') || 'gol')}
	<div data-testid="exercise-multi">
		<ExerciseList exercises={data.library} mode="multi" bind:filters={multiFilters} bind:selected />
	</div>
	{@render current('exercise-multi', selected.join(', ') || 'gol')}
{/snippet}

{#snippet exerciseMedia()}
	<div class="max-w-80">
		<ExerciseMedia
			name="Doar imagine"
			media={{ video: null, smallVideo: null, image: '/icon-512.png' }}
		/>
	</div>
{/snippet}

{#snippet tabBar()}
	<div class="rounded-lg border md:w-20">
		<TabBar items={TABS} pathname="/exercitii/goblet-squat" label="Exemplu" />
	</div>
{/snippet}

{#snippet subpageHeader()}
	<SubpageHeader title="Goblet squat" back="/" />
	<SubpageHeader title="Barbell sumo deadlift from blocks" back="/">
		{#snippet actions()}
			<Menu label="Opțiuni" items={[{ value: 'edit', label: 'Corectează' }]} onselect={() => {}} />
		{/snippet}
	</SubpageHeader>
{/snippet}

{#snippet adviceCard()}
	{#each ADVICE as advice (advice.id)}
		<AdviceCard
			{advice}
			exercises={data.library}
			warnings={[]}
			barCounted={BAR_COUNTED}
			oncancel={() => {}}
			onaccept={() => {}}
			ondismiss={() => {}}
			onhideexercise={() => {}}
		/>
	{/each}
{/snippet}

{#snippet weekNumbers()}
	<WeekNumbers
		now={{ activeDays: 3, sets: 24, minutes: 96 }}
		before={{ activeDays: 2, sets: 18, minutes: 70 }}
	/>
	<WeekNumbers now={{ activeDays: 0, sets: 0, minutes: 0 }} before={null} />
{/snippet}

{#snippet muscleBars()}
	<MuscleBars
		aim={10}
		muscles={[
			{ muscle: 'calves', sets: 0 },
			{ muscle: 'triceps', sets: 4.5 },
			{ muscle: 'chest', sets: 25 }
		]}
	/>
{/snippet}

{#snippet lineChart()}
	<LineChart label="Cel mai greu set" points={LINE} unit="kg" from="2026-10-01" to="2026-12-25" />
{/snippet}

{#snippet warningList()}
	<WarningList
		warnings={[
			{
				id: 'day_too_much',
				text: 'Pieptul are 12 seturi azi, peste limita de 10.',
				exerciseIds: []
			},
			{
				id: 'too_fast',
				text: 'Săptămâna asta faci mult peste obicei: pieptul 15 seturi față de 8.',
				exerciseIds: []
			}
		]}
		ondismiss={{ too_fast: () => {} }}
	/>
{/snippet}
