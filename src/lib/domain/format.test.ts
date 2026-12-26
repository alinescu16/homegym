import { expect, test } from 'vitest';
import {
	formatBytes,
	countText,
	formatClock,
	formatDate,
	formatDay,
	formatKg,
	parseKg,
	shortDay
} from './format.js';

test.each([
	[40000, '40 kg'],
	[7500, '7,5 kg'],
	[2500, '2,5 kg'],
	[1250, '1,25 kg'],
	[0, '0 kg']
])('kg %i', (grams, text) => expect(formatKg(grams)).toBe(text));

test.each([
	[0, '0:00'],
	[35_999, '0:35'],
	[724_000, '12:04'],
	[3_723_000, '1:02:03'],
	[-5, '0:00']
])('clock %i', (ms, text) => expect(formatClock(ms)).toBe(text));

test('days', () => {
	expect(formatDay('2026-12-26', '2026-12-26')).toBe('Azi');
	expect(formatDay('2026-12-25', '2026-12-26')).toBe('Ieri');
	expect(formatDay('2026-12-25', '2026-12-28')).toBe('vineri, 25 decembrie');
	expect(formatDay('2025-12-25', '2026-12-28')).toBe('joi, 25 decembrie 2025');
});

test('the date is written out, also for today', () => {
	expect(formatDate('2026-12-25')).toBe('vineri, 25 decembrie');
});

test.each([
	['2,5', 2500],
	['2.5', 2500],
	[' 2,5 kg ', 2500],
	['6,75', 6750],
	['0', 0],
	['', null],
	['abc', null],
	['1,255', null],
	['-5', null],
	['1,2,3', null],
	['1e3', null]
])('parseKg %j', (text, grams) => expect(parseKg(text)).toBe(grams));

test.each([
	[1, '1 set'],
	[0, '0 seturi'],
	[19, '19 seturi'],
	[20, '20 de seturi'],
	[101, '101 seturi'],
	[120, '120 de seturi']
])('countText %i', (n, text) => expect(countText(n, 'set', 'seturi')).toBe(text));

test('a day inside a sentence', () => {
	const words = (day: string) => shortDay(day, '2026-12-25');
	expect(words('2026-12-25')).toBe('azi');
	expect(words('2026-12-24')).toBe('ieri');
	expect(words('2026-12-12')).toBe('12 decembrie');
	expect(words('2025-12-12')).toBe('12 decembrie 2025');
});

test.each([
	[0, '0 KB'],
	[98_304, '96 KB'],
	[1_048_000, '1,0 MB'],
	[4_613_734, '4,4 MB']
])('%i bytes are %s', (bytes, text) => {
	expect(formatBytes(bytes)).toBe(text);
});
