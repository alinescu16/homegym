import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { importId, parseLog } from './import-log.mjs';

type Json = Record<string, { name: string; logType: string }>;
const read = (name: string) =>
	JSON.parse(readFileSync(`data/exercises.${name}.json`, 'utf8')) as Json;
const [base, app] = [read('base'), read('app')];
const exercises = Object.keys(app).map((id) => ({
	id,
	name: base[id].name,
	logType: app[id].logType
}));

const HEAD = '| Date | Exercise | Sets x reps or time | Weight | Notes |\n|---|---|---|---|---|\n';
const parse = (text: string, map: Record<string, string> = {}) =>
	parseLog(text, exercises, { today: '2026-12-25', map });
const row = (cells: Partial<Record<'date' | 'name' | 'sets' | 'weight' | 'note', string>>) => {
	const { date = '2026-12-20', name = 'Push-up', sets = '1 x 10', weight = '-', note = '' } = cells;
	return parse(`${HEAD}| ${[date, name, sets, weight, note].join(' | ')} |\n`);
};
/** The one row, which must have no problem. */
const good = (cells: Parameters<typeof row>[0]) => {
	const { rows, problems } = row(cells);
	expect(problems).toEqual([]);
	return rows[0];
};
const reason = (cells: Parameters<typeof row>[0], map?: Record<string, string>) => {
	const { date = '2026-12-20', name = 'Push-up', sets = '1 x 10', weight = '-', note = '' } = cells;
	const { rows, problems } = parse(
		`${HEAD}| ${[date, name, sets, weight, note].join(' | ')} |\n`,
		map
	);
	expect(rows).toEqual([]);
	expect(problems).toHaveLength(1);
	return problems[0].reason;
};

const reps = (...counts: number[]) => counts.map((count) => ({ reps: count }));
const F = { toFailure: true };
const time = (...seconds: number[]) => seconds.map((each) => ({ durationMs: each * 1000 }));

describe('sets', () => {
	test.each([
		['3 x 10', reps(10, 10, 10)],
		['3x10', reps(10, 10, 10)],
		['3 × 10', reps(10, 10, 10)],
		['3 X 10 reps', reps(10, 10, 10)],
		['12', reps(12)],
		['10, 10, 8', reps(10, 10, 8)],
		['2 x 10, 1 x 8', reps(10, 10, 8)],
		['3 x 12 / side', reps(12, 12, 12)],
		['3 x 12 pe parte', reps(12, 12, 12)],
		['2 x to failure', [F, F]],
		['to failure (15)', [{ reps: 15, ...F }]],
		['2 x 10, to failure', [...reps(10, 10), F]]
	])('%s', (text, sets) => {
		expect(good({ sets: text }).sets).toEqual(sets);
	});

	test.each([
		['3 x 30 s', time(30, 30, 30)],
		['3 x 0:45', time(45, 45, 45)],
		['35 min', time(2100)],
		['1:30 min', time(90)],
		['30s, 40 sec', time(30, 40)]
	])('%s', (text, sets) => {
		expect(good({ name: 'Forearm plank', sets: text }).sets).toEqual(sets);
	});

	test.each([
		'3 x 8-10',
		'3 x 8–10',
		'câteva',
		'',
		'-',
		'0 x 10',
		'3 x 0',
		'3 x 1000',
		'1,5 min',
		'3 x',
		'10 / 8'
	])('never a guess: "%s"', (sets) => {
		expect(reason({ sets })).toMatch(/Nu înțeleg seturile|pe timp|pe repetări/);
	});

	test('time for reps, and the reverse', () => {
		expect(reason({ sets: '3 x 30 s' })).toContain('pe repetări');
		expect(reason({ name: 'Forearm plank', sets: '3 x 10' })).toContain('pe timp');
		expect(reason({ name: 'Forearm plank', sets: 'to failure' })).toContain('pe timp');
	});
});

describe('weight', () => {
	test.each([
		['40', 40_000],
		['40 kg', 40_000],
		['7,5 kg', 7500],
		['7.5kg', 7500],
		['2 x 10 kg', 10_000],
		['2×12,5', 12_500],
		['-', undefined],
		['–', undefined],
		['BW', undefined],
		['bw', undefined],
		['', undefined]
	])('"%s"', (weight, weightG) => {
		const { sets, note } = good({ name: 'Hammer curl', sets: '2 x 10', weight, note: 'bine' });
		expect(sets).toEqual([1, 2].map(() => ({ reps: 10, ...(weightG ? { weightG } : {}) })));
		expect(note).toBe('bine');
	});

	test.each(['greu', '40-45', '40, 45', '3 x 10 kg', '900 kg', '-5'])('unclear: "%s"', (weight) => {
		expect(reason({ name: 'Hammer curl', weight })).toContain('Nu înțeleg greutatea');
	});

	test('kept in the note where it has no place', () => {
		expect(good({ weight: '10 kg' })).toMatchObject({ sets: reps(10), note: 'Greutate: 10 kg' });
		expect(good({ weight: 'bandă roșie', note: 'ușor' }).note).toBe('ușor. Greutate: bandă roșie');
		expect(good({ name: 'Farmer’s walk', sets: '40 s', weight: '20' }).sets).toEqual([
			{ durationMs: 40_000, weightG: 20_000 }
		]);
	});
});

describe('days', () => {
	test.each([
		['2026-12-25', '2026-12-25'],
		['25.12.2026', '2026-12-25'],
		['5.1.2026', '2026-01-05']
	])('%s', (date, day) => {
		expect(good({ date }).day).toBe(day);
	});
	test.each([
		['25.12', 'ziua'],
		['', 'ziua'],
		['azi', 'ziua'],
		['2026-02-30', 'ziua'],
		['31.11.2026', 'ziua'],
		['2026-12-26', 'viitor']
	])('"%s" is a problem', (date, sentence) => {
		expect(reason({ date })).toContain(sentence);
	});
});

describe('names', () => {
	test.each([
		['Push-up', 'fullpushup'],
		['push ups', 'fullpushup'],
		['PUSHUPS', 'fullpushup'],
		['Barbell bench press', 'bench'],
		['bench', 'bench'],
		['farmer’s walks', 'farmer'],
		["Farmer's walk", 'farmer']
	])('%s', (name, id) => {
		const sets = id === 'farmer' ? '30 s' : '1 x 10';
		expect(good({ name, sets }).exerciseId).toBe(id);
	});

	test('an unknown one, with those near it', () => {
		const text = reason({ name: 'Push ups pe genunchi' });
		expect(text).toContain('Nu cunosc exercițiul „Push ups pe genunchi”');
		expect(text.match(/\([a-z0-9]+\)/g)!.length).toBeLessThanOrEqual(3);
		expect(text).toContain('(fullpushup)');
		expect(reason({ name: 'Zzzz' })).toBe('Nu cunosc exercițiul „Zzzz”.');
	});

	test('settled by a map', () => {
		const text = `${HEAD}| 2026-12-20 | Push  ups pe genunchi | 3 x 10 | - | |`;
		const map = { 'push ups pe genunchi': 'kneepushup' };
		expect(parse(text, map).rows).toMatchObject([{ exerciseId: 'kneepushup' }]);
		expect(() => parse(text, { x: 'nu-exista' })).toThrow('nu-exista');
		// It wins over the names of the app.
		expect(parse(`${HEAD}| 2026-12-20 | Push-up | 10 | | |`, { 'push-up': 'pushup' }).rows[0]) //
			.toMatchObject({ exerciseId: 'pushup' });
	});
});

describe('the file', () => {
	test('only its table, with the lines of the file', () => {
		const text = [
			'\uFEFF# Jurnal',
			'',
			'| Date | Food |',
			'|---|---|',
			'| 2026-12-20 | mere |',
			'',
			'| DATE | exercise | Sets X Reps or Time | WEIGHT | notes |',
			'| :-- | --- | --- | --- | --: |',
			'| 2026-12-20 | Push-up | 2 x 10 | - | a \\| b |',
			'| 2026-12-21 | Push-up | 8 |',
			'| 2026-12-21 | Push-up | multe | - | |',
			'',
			'Text | cu | bare',
			'| 2026-12-22 | Push-up | 3 x 10 | - | in no table |'
		].join('\r\n');
		expect(parse(text)).toEqual({
			rows: [
				{
					line: 9,
					day: '2026-12-20',
					exerciseId: 'fullpushup',
					nth: 1,
					sets: reps(10, 10),
					note: 'a | b'
				},
				{ line: 10, day: '2026-12-21', exerciseId: 'fullpushup', nth: 1, sets: reps(8), note: '' }
			],
			problems: [
				{
					line: 11,
					text: '| 2026-12-21 | Push-up | multe | - | |',
					reason: expect.stringContaining('multe') as string
				}
			]
		});
		expect(parse('nimic')).toEqual({ rows: [], problems: [] });
	});

	test('a long note is a problem, not cut', () => {
		expect(reason({ note: 'x'.repeat(501) })).toContain('500');
	});

	test('a row keeps its number when one before it is repaired', () => {
		const second = '| 2026-12-20 | Push-up | 12 | - | |';
		const nth = (first: string) =>
			parse(`${HEAD}${first}\n${second}`).rows.find(({ sets }) => sets[0].reps === 12)?.nth;
		expect(nth('| 2026-12-20 | Push-up | multe | - | |')).toBe(2);
		expect(nth('| 2026-12-20 | Push-up | 10 | - | |')).toBe(2);
	});
});

test('ids are always the same, and of the shape the server accepts', () => {
	const id = importId('2026-12-20', 'fullpushup', 1);
	expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
	expect(importId('2026-12-20', 'fullpushup', 1)).toBe(id);
	const others = [
		importId('2026-12-20', 'fullpushup', 2),
		importId('2026-12-20', 'fullpushup', 1, 1),
		importId('2026-12-20', 'fullpushup', 11)
	];
	expect(new Set([id, ...others]).size).toBe(4);
});
