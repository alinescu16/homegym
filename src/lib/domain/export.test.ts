import { expect, test } from 'vitest';
import { exportCsv } from './export.js';
import { entry, MIN, set, T, TZ } from './log-fixtures.js';
import { timeOf } from './day.js';

const HEADER =
	'Zi;Ora;Exercițiu;Set;Repetări;To failure;Greutate (kg);Bara inclusă;Durată (s);Ritm;Pauză (s);Cum a fost;Notă';
/** The lines without the mark at the start and the header. */
const lines = (...given: Parameters<typeof exportCsv>[0]) => {
	const text = exportCsv(given, TZ);
	expect(text.startsWith(`\uFEFF${HEADER}\r\n`)).toBe(true);
	expect(text.endsWith('\r\n')).toBe(true);
	return text.split('\r\n').slice(1, -1);
};

test('one line per set, in time order', () => {
	const bench = entry({
		id: 'b',
		day: '2026-12-25',
		exerciseName: 'Bench press',
		startedAt: T,
		barCounted: false,
		feel: 'hard',
		sets: [
			set({
				id: '1',
				startedAt: T,
				stoppedAt: T + 35_400,
				durationMs: 35_400,
				reps: 10,
				weightG: 42_500,
				createdAt: T
			}),
			set({
				id: '2',
				startedAt: T + 100_000,
				stoppedAt: null,
				durationMs: null,
				reps: null,
				toFailure: true,
				weightG: 7500,
				createdAt: T + 1
			}),
			set({ id: '3', deletedAt: T, createdAt: T + 2 })
		]
	});
	const walk = entry({
		id: 'w',
		day: '2026-12-24',
		exerciseName: 'Walk',
		logType: 'walk',
		startedAt: T - 24 * 60 * MIN,
		sets: [
			set({
				id: '4',
				startedAt: null,
				stoppedAt: null,
				reps: null,
				weightG: null,
				durationMs: 1_200_000,
				pace: 'brisk'
			})
		]
	});
	const [first, second] = [timeOf(T, TZ), timeOf(T + 100_000, TZ)];
	expect(lines(bench, walk)).toEqual([
		'2026-12-24;;Walk;1;;nu;;;1200;vioi;;;',
		`2026-12-25;${first};Bench press;1;10;nu;42,5;nu;35;;65;prea greu;`,
		`2026-12-25;${second};Bench press;2;;da;7,5;nu;;;;prea greu;`
	]);
});

test('text that a spreadsheet would misread', () => {
	const noted = (note: string) =>
		lines(entry({ note, sets: [set({})] }))[0]
			.split(';')
			.slice(HEADER.split(';').length - 1)
			.join(';');
	expect(noted('simplu, cu virgulă')).toBe('simplu, cu virgulă');
	expect(noted('a;b')).toBe('"a;b"');
	expect(noted('zis "gata"')).toBe('"zis ""gata"""');
	expect(noted('rând\nnou')).toBe('"rând\nnou"');
	for (const sign of ['=', '+', '-', '@']) expect(noted(`${sign}1+1`)).toBe(`'${sign}1+1`);
	expect(noted('=A1;"x"')).toBe('"\'=A1;""x"""');
});

test('nothing logged', () => {
	expect(lines()).toEqual([]);
});
