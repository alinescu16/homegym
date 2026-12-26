import { expect, test } from 'vitest';
import { choiceQuery, chosenDay, chosenMonth } from './day-choice.js';

const TODAY = '2026-12-26';

test.each([
	['2026-12-25', '2026-12-25'],
	['2024-02-29', '2024-02-29'],
	[TODAY, TODAY],
	['2026-12-27', TODAY],
	['2026-02-30', TODAY],
	['abc', TODAY],
	['', TODAY],
	[null, TODAY]
])('the day %s is %s', (wanted, day) => {
	expect(chosenDay(wanted, TODAY)).toBe(day);
});

test.each([
	['2026-10', '2026-11-05', '2026-10'],
	['2026-12', '2026-11-05', '2026-12'],
	['2027-01', '2026-11-05', '2026-11'],
	['2026-13', '2026-11-05', '2026-11'],
	[null, '2026-11-05', '2026-11'],
	[null, TODAY, '2026-12']
])('the month %s with the day %s is %s', (wanted, day, month) => {
	expect(chosenMonth(wanted, day, TODAY)).toBe(month);
});

test.each([
	[TODAY, '2026-12', ''],
	['2026-12-03', '2026-12', '?zi=2026-12-03'],
	['2026-11-30', '2026-11', '?zi=2026-11-30&luna=2026-11'],
	['2026-11-30', '2026-12', '?zi=2026-11-30&luna=2026-12'],
	[TODAY, '2026-11', '?luna=2026-11']
])('%s in %s is written %j, and read back the same', (day, month, query) => {
	expect(choiceQuery(day, month, TODAY)).toBe(query);
	const read = new URLSearchParams(query);
	expect(chosenDay(read.get('zi'), TODAY)).toBe(day);
	expect(chosenMonth(read.get('luna'), day, TODAY)).toBe(month);
});
