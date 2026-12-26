import { expect, test } from 'vitest';
import { addDays, atTime, dayOf, isDay, timeOf, weekOf } from './day.js';

const tz = 'Europe/Bucharest';

test('uses the zone, not UTC', () => {
	expect(dayOf(Date.UTC(2026, 11, 25, 21, 59), tz)).toBe('2026-12-25');
	expect(dayOf(Date.UTC(2026, 11, 25, 22, 0), tz)).toBe('2026-12-26');
	expect(dayOf(Date.UTC(2026, 6, 1, 21, 0), tz)).toBe('2026-07-02');
});

test('adds days across clock changes, months and leap days', () => {
	expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
	expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
	expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
	expect(addDays('2026-10-26', -1)).toBe('2026-10-25');
	expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
	expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
});

test('a time of a day in the zone, and back', () => {
	expect(atTime('2026-12-25', '16:02', tz)).toBe(Date.UTC(2026, 11, 25, 14, 2));
	expect(atTime('2026-07-01', '16:02', tz)).toBe(Date.UTC(2026, 6, 1, 13, 2));
	expect(timeOf(Date.UTC(2026, 11, 25, 14, 2), tz)).toBe('16:02');
	expect(timeOf(Date.UTC(2026, 11, 25, 22, 5), tz)).toBe('00:05');
	for (const time of ['00:00', '02:59', '04:00', '23:59']) {
		for (const day of ['2026-03-29', '2026-10-25', '2026-12-31']) {
			const ms = atTime(day, time, tz);
			expect([dayOf(ms, tz), timeOf(ms, tz)]).toEqual([day, time]);
		}
	}
});

test('a time the clocks skip stays on its day', () => {
	expect(dayOf(atTime('2026-03-29', '03:30', tz), tz)).toBe('2026-03-29');
	// Here midnight itself is skipped.
	expect(dayOf(atTime('2026-09-06', '00:30', 'America/Santiago'), 'America/Santiago')).toBe(
		'2026-09-06'
	);
});

test('a week starts on Monday', () => {
	const week = ['21', '22', '23', '24', '25', '26', '27'].map((day) => `2026-12-${day}`);
	expect(weekOf('2026-12-27')).toEqual(week);
	expect(weekOf('2026-12-21')).toEqual(week);
	expect(weekOf('2027-01-01')[0]).toBe('2026-12-28');
});

test.each([
	['2026-12-25', true],
	['2028-02-29', true],
	['2026-02-30', false],
	['2026-13-01', false],
	['2026-1-1', false],
	['azi', false],
	['', false]
])('is %j a day', (text, answer) => expect(isDay(text)).toBe(answer));
