import { countText, formatClock, formatKg, formatKgNumber, shortDate } from './format.js';
import type { ChartPoint } from './progress.js';

/** Stored as grams, reps, ms and ms. */
export type ChartUnit = 'kg' | 'reps' | 'time' | 'minutes';

const S = 1000;
const MIN = 60 * S;
/** The steps an axis can have, in the stored unit; beyond them the last one doubles. */
const STEPS: Record<ChartUnit, number[]> = {
	kg: [2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000].map((kg) => kg * 1000),
	reps: [1, 2, 5, 10, 20, 25, 50],
	time: [5 * S, 10 * S, 15 * S, 30 * S, MIN, 2 * MIN, 5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN],
	minutes: [5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN, 60 * MIN, 120 * MIN, 300 * MIN]
};
const FEWEST = 3;
const MOST = 5;

/** 3 to 5 round values around the data; an axis that would be too short grows, up first. */
export function axisTicks(min: number, max: number, unit: ChartUnit): number[] {
	const steps = STEPS[unit];
	const between = (step: number) => [Math.floor(min / step), Math.ceil(max / step)];
	const fits = (step: number) => {
		const [low, high] = between(step);
		return high - low < MOST;
	};
	let step = steps.find(fits) ?? steps.at(-1)!;
	while (!fits(step)) step *= 2;
	let [low, high] = between(step);
	if (high - low + 1 < FEWEST) high++;
	if (high - low + 1 < FEWEST) {
		if (low > 0) low--;
		else high++;
	}
	return Array.from({ length: high - low + 1 }, (_, n) => (low + n) * step);
}

/** "45 kg", "12 repetări", "1:30", "35 min" */
export function valueText(value: number, unit: ChartUnit): string {
	switch (unit) {
		case 'kg':
			return formatKg(value);
		case 'reps':
			return countText(value, 'repetare', 'repetări');
		case 'time':
			return formatClock(value);
		case 'minutes':
			return `${Math.round(value / MIN)} min`;
	}
}

/** The value of a point: "45 kg", "1:30 cu 10 kg" */
export function pointValue({ value, weightG }: ChartPoint, unit: ChartUnit): string {
	return `${valueText(value, unit)}${weightG === undefined ? '' : ` cu ${formatKg(weightG)}`}`;
}

/** The same beside the axis, where the unit is known. */
export function tickText(value: number, unit: ChartUnit): string {
	if (unit === 'kg') return formatKgNumber(value);
	if (unit === 'time') return formatClock(value);
	return String(unit === 'reps' ? value : Math.round(value / MIN));
}

/** When a point is: "25 decembrie", or its week; with the year when it differs from that of `to`. */
export function pointDay({ day, untilToday }: ChartPoint, unit: ChartUnit, to: string): string {
	const week = unit === 'minutes' ? 'săptămâna din ' : '';
	return `${week}${shortDate(day, to)}${untilToday ? ', până azi' : ''}`;
}

/** "25 decembrie: 65 kg" */
export function pointText(point: ChartPoint, unit: ChartUnit, to: string): string {
	return `${pointDay(point, unit, to)}: ${pointValue(point, unit)}`;
}

/** What the line says, in words; a week that isn't over can't be compared. */
export function chartSummary(all: ChartPoint[], unit: ChartUnit): string {
	const points = all.filter(({ untilToday }) => !untilToday);
	const [first, last] = [points[0], points.at(-1)];
	if (!first || !last) return '';
	const [from, to] = [pointValue(first, unit), pointValue(last, unit)];
	const on = ({ day }: ChartPoint, other: ChartPoint) => {
		const date = shortDate(day, other.day);
		return unit === 'minutes' ? `în săptămâna din ${date}` : `pe ${date}`;
	};
	if (first === last) return `${to} ${on(last, first)}.`;
	const [start, end] = [on(first, last), on(last, first)];
	const most = pointValue(
		points.reduce((most, point) => (point.value > most.value ? point : most)),
		unit
	);
	const change =
		from === to ? `La fel ${start} și ${end}: ${to}.` : `De la ${from} ${start} la ${to} ${end}.`;
	return `${change} Cel mai mult: ${most}.`;
}
