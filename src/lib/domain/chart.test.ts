import { describe, expect, test } from 'vitest';
import {
	axisTicks,
	chartSummary,
	pointText,
	tickText,
	valueText,
	type ChartUnit
} from './chart.js';

const MIN = 60_000;

describe('the values on the axis', () => {
	const kg = (min: number, max: number) =>
		axisTicks(min * 1000, max * 1000, 'kg').map((grams) => grams / 1000);

	test('round, around the data', () => {
		expect(kg(40, 65)).toEqual([40, 50, 60, 70]);
		expect(axisTicks(30_000, 95_000, 'time')).toEqual([30_000, 60_000, 90_000, 120_000]);
		expect(axisTicks(0, 35 * MIN, 'minutes')).toEqual([0, 10, 20, 30, 40].map((m) => m * MIN));
	});

	test('one value has room on both sides', () => {
		expect(kg(40, 40)).toEqual([37.5, 40, 42.5]);
	});

	test('reps are whole and never below 0', () => {
		expect(axisTicks(8, 9, 'reps')).toEqual([8, 9, 10]);
		expect(axisTicks(1, 1, 'reps')).toEqual([0, 1, 2]);
		expect(axisTicks(0, 0, 'reps')).toEqual([0, 1, 2]);
	});

	test('3 to 5 of them, whatever the data', () => {
		for (const unit of ['kg', 'reps', 'time', 'minutes'] as ChartUnit[]) {
			for (let max = 0; max < 60_000_000; max = max * 1.7 + 1) {
				for (const min of [0, max / 3, max * 0.9, max]) {
					const [low, high] = [Math.floor(min), Math.floor(max)];
					const ticks = axisTicks(low, high, unit);
					expect(ticks.length).toBeGreaterThanOrEqual(3);
					expect(ticks.length).toBeLessThanOrEqual(5);
					expect(ticks[0]).toBeGreaterThanOrEqual(0);
					expect(ticks[0]).toBeLessThanOrEqual(low);
					expect(ticks.at(-1)).toBeGreaterThanOrEqual(high);
				}
			}
		}
	});
});

test('values in words', () => {
	expect(valueText(45_000, 'kg')).toBe('45 kg');
	expect(valueText(12, 'reps')).toBe('12 repetări');
	expect(valueText(90_000, 'time')).toBe('1:30');
	expect(valueText(35 * MIN + 20_000, 'minutes')).toBe('35 min');
	expect(tickText(42_500, 'kg')).toBe('42,5');
	expect(tickText(90_000, 'time')).toBe('1:30');
	expect(tickText(35 * MIN, 'minutes')).toBe('35');
});

test('a point, by its day or its week', () => {
	const point = { day: '2026-12-21', value: 65_000 };
	expect(pointText(point, 'kg', '2026-12-25')).toBe('21 decembrie: 65 kg');
	expect(pointText(point, 'kg', '2027-01-02')).toBe('21 decembrie 2026: 65 kg');
	expect(pointText({ ...point, value: 35 * MIN }, 'minutes', '2026-12-25')).toBe(
		'săptămâna din 21 decembrie: 35 min'
	);
});

test('the week that goes on is marked and stays out of the summary', () => {
	const week = (day: string, minutes: number) => ({ day, value: minutes * MIN });
	const now = { ...week('2026-12-21', 5), untilToday: true as const };
	expect(pointText(now, 'minutes', '2026-12-25')).toBe(
		'săptămâna din 21 decembrie, până azi: 5 min'
	);
	expect(chartSummary([week('2026-12-07', 30), week('2026-12-14', 40), now], 'minutes')).toBe(
		'De la 30 min în săptămâna din 7 decembrie la 40 min în săptămâna din 14 decembrie. Cel mai mult: 40 min.'
	);
	expect(chartSummary([week('2026-12-14', 40), now], 'minutes')).toBe(
		'40 min în săptămâna din 14 decembrie.'
	);
	expect(chartSummary([now], 'minutes')).toBe('');
});

test('a time with a weight says both', () => {
	const held = (day: string, s: number, kg: number) => ({
		day,
		value: s * 1000,
		weightG: kg * 1000
	});
	const [first, last] = [held('2026-12-01', 90, 10), held('2026-12-20', 60, 20)];
	expect(pointText(last, 'time', '2026-12-25')).toBe('20 decembrie: 1:00 cu 20 kg');
	expect(chartSummary([first, last], 'time')).toBe(
		'De la 1:30 cu 10 kg pe 1 decembrie la 1:00 cu 20 kg pe 20 decembrie. Cel mai mult: 1:30 cu 10 kg.'
	);
});

test('the summary', () => {
	const points = (...values: [string, number][]) =>
		values.map(([day, kg]) => ({ day, value: kg * 1000 }));
	const both = points(['2026-10-01', 40], ['2026-12-25', 65]);
	expect(chartSummary(both, 'kg')).toBe(
		'De la 40 kg pe 1 octombrie la 65 kg pe 25 decembrie. Cel mai mult: 65 kg.'
	);
	expect(chartSummary(points(['2025-10-01', 40], ['2026-12-25', 65]), 'kg')).toBe(
		'De la 40 kg pe 1 octombrie 2025 la 65 kg pe 25 decembrie 2026. Cel mai mult: 65 kg.'
	);
	const same = points(['2026-10-01', 40], ['2026-11-01', 45], ['2026-12-25', 40]);
	expect(chartSummary(same, 'kg')).toBe(
		'La fel pe 1 octombrie și pe 25 decembrie: 40 kg. Cel mai mult: 45 kg.'
	);
	expect(chartSummary(both.slice(1), 'kg')).toBe('65 kg pe 25 decembrie.');
	expect(chartSummary([], 'kg')).toBe('');
});
