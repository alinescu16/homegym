import { expect, test } from 'vitest';
import type { EntryWithSets } from './log.js';
import { doneText, doneThisWeek } from './week-done.js';

/** A Saturday; its week begins on the 21st. */
const TODAY = '2026-12-26';

const entry = (exerciseId: string, day: string, sets = 1) =>
	({ exerciseId, day, sets: Array.from({ length: sets }, () => ({})) }) as EntryWithSets;

test('the days of this week, once each and in order', () => {
	const done = doneThisWeek(
		[
			entry('plank', '2026-12-23'),
			entry('plank', '2026-12-21'),
			entry('plank', '2026-12-23', 3),
			entry('squat', '2026-12-20'),
			entry('curl', '2026-12-26'),
			entry('curl', '2026-12-27'),
			entry('dip', '2026-12-24', 0)
		],
		TODAY
	);
	expect(Object.fromEntries(done)).toEqual({
		plank: ['2026-12-21', '2026-12-23'],
		curl: ['2026-12-26']
	});
});

test('on Monday the days of before are over', () => {
	const entries = [entry('plank', '2026-12-27'), entry('curl', '2026-12-28')];
	expect([...doneThisWeek(entries, '2026-12-27').keys()]).toEqual(['plank']);
	expect([...doneThisWeek(entries, '2026-12-28').keys()]).toEqual(['curl']);
});

test('a week over the end of a year', () => {
	const entries = [entry('plank', '2026-12-28'), entry('plank', '2027-01-01')];
	expect(doneThisWeek(entries, '2027-01-02').get('plank')).toHaveLength(2);
});

test.each([
	[['2026-12-21', '2026-12-23'], 'Făcut luni și miercuri'],
	[['2026-12-21', TODAY], 'Făcut azi și luni'],
	[['2026-12-25'], 'Făcut ieri'],
	[[TODAY], 'Făcut azi'],
	[['2026-12-21', '2026-12-22', '2026-12-25', TODAY], 'Făcut azi, ieri, luni și marți']
])('%j: %s', (days, text) => {
	expect(doneText(days, TODAY)).toBe(text);
});
