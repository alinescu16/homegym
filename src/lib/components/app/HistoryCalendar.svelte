<script lang="ts">
	import { parseDate, type DateValue } from '@internationalized/date';
	import { untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Calendar, Day } from '#lib/components/ui/calendar/index.js';
	import { dayName, FULL_MINUTES, type DaySummary } from '#lib/domain/day-summary.js';

	type Props = {
		/** `YYYY-MM` */
		month: string;
		/** The first month there is. */
		firstMonth: string;
		/** Days that are missing are empty. */
		days: Record<string, DaySummary>;
		/** The last day that can be opened. */
		today: string;
		/** The day that is open. */
		day?: string;
		onmonth: (month: string) => void;
		onday: (day: string) => void;
	};

	let { month, firstMonth, days, today, day: open, onmonth, onday }: Props = $props();

	const monthOf = (date: string) => date.slice(0, 7);
	const monthName = new Intl.DateTimeFormat('ro', { timeZone: 'UTC', month: 'long' });
	const nameOfMonth = (number: number) => {
		const name = monthName.format(Date.UTC(2000, number - 1));
		return name[0].toUpperCase() + name.slice(1);
	};

	const startOf = (month: string) =>
		parseDate(open && monthOf(open) === month ? open : `${month}-01`);
	/** The day that has the keyboard, and with it the month that is shown. */
	let focused = $state.raw<DateValue>(untrack(() => startOf(month)));
	const selected = $derived(open ? parseDate(open) : undefined);
	let before = untrack(() => open);
	$effect.pre(() => {
		const [wanted, isOther] = [month, open !== before];
		before = open;
		untrack(() => {
			if (isOther || monthOf(focused.toString()) !== wanted) focused = startOf(wanted);
		});
	});
	function focus(date: DateValue | undefined) {
		// The component goes to the month of its value by itself, also when another one is asked for.
		if (!date || date === selected) return;
		focused = date;
		const next = monthOf(date.toString());
		if (next !== month) onmonth(next);
	}

	const summaryOf = (day: string): DaySummary =>
		days[day] ?? { day, sets: 0, minutes: 0, kind: 'empty' };
	const shadeOf = (kind: DaySummary['kind']) => [
		kind === 'active' && 'bg-day-active',
		kind === 'full' && 'bg-day-full'
	];
</script>

<div class="flex flex-col gap-1">
	<Calendar
		type="single"
		locale="ro"
		calendarLabel="Calendar"
		prevLabel="Luna trecută"
		nextLabel="Luna viitoare"
		weekStartsOn={1}
		weekdayFormat="long"
		monthFormat={nameOfMonth}
		disableDaysOutsideMonth
		minValue={parseDate(`${firstMonth}-01`)}
		maxValue={parseDate(today)}
		value={selected}
		bind:placeholder={() => focused, focus}
		class="w-full p-0 [--cell-size:--spacing(11)] md:[--cell-size:--spacing(14)] md:landscape:[--cell-size:--spacing(12)] [&_[data-calendar-header]]:text-base [&_tbody_tr]:mt-1 [&_td]:w-auto [&_td]:flex-1 [&_th]:w-auto [&_th]:flex-1"
	>
		{#snippet day({ day: date, outsideMonth }: { day: DateValue; outsideMonth: boolean })}
			{#if !outsideMonth}{@render cell(summaryOf(date.toString()))}{/if}
		{/snippet}
	</Calendar>

	<div class="flex min-h-11 items-center gap-4 text-sm text-muted-foreground">
		<span class="flex items-center gap-1.5">{@render sample('active')} zi activă</span>
		<span class="flex items-center gap-1.5">
			{@render sample('full')} de la {FULL_MINUTES} min
		</span>
		{#if month !== monthOf(today)}
			<Button
				variant="ghost"
				class="-mr-3 ml-auto px-3 text-sm"
				onclick={() => onmonth(monthOf(today))}
			>
				Luna asta
			</Button>
		{/if}
	</div>
</div>

{#snippet cell(summary: DaySummary)}
	<Day>
		{#snippet child({ props, disabled })}
			<button
				{...props}
				type="button"
				data-kind={summary.kind}
				aria-label={dayName(summary)}
				aria-current={summary.day === today ? 'date' : undefined}
				class={[
					'relative flex h-(--cell-size) w-full cursor-pointer items-center justify-center rounded-md text-sm -outline-offset-2 md:text-base',
					shadeOf(summary.kind),
					disabled
						? 'cursor-default text-muted-foreground opacity-50'
						: summary.kind === 'empty' && 'hover:bg-muted',
					summary.day === open && 'ring-2 ring-primary ring-inset'
				]}
				onclick={() => !disabled && onday(summary.day)}
				onkeydown={(event) => {
					// The component would say in English what was selected.
					if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
				}}
			>
				<span
					class={[
						'flex size-7 items-center justify-center rounded-full',
						summary.day === today && 'bg-foreground font-semibold text-background'
					]}
				>
					{Number(summary.day.slice(8))}
				</span>
				{#if summary.kind === 'full'}{@render dot()}{/if}
			</button>
		{/snippet}
	</Day>
{/snippet}

{#snippet sample(kind: DaySummary['kind'])}
	<span aria-hidden="true" class={['relative size-5 rounded-sm text-foreground', shadeOf(kind)]}>
		{#if kind === 'full'}{@render dot()}{/if}
	</span>
{/snippet}

{#snippet dot()}
	<span data-dot class="absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current"
	></span>
{/snippet}
