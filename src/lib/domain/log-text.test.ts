import { expect, test } from 'vitest';
import type { LogSet } from './log.js';
import { durationText, groupSets, lastTimeText, planItemText, setText } from './log-text.js';
import { entry, MIN, running, set, T, unclocked } from './log-fixtures.js';

/** An entry whose sets follow one another. */
const of = (
	sets: Partial<LogSet>[],
	fields: Parameters<typeof entry>[0] = { logType: 'weight_reps', load: 'barbell' }
) =>
	entry({
		...fields,
		sets: sets.map((s, n) => unclocked({ id: String(n), createdAt: T + n, ...s }))
	});
const reps = (weightG: number | null, ...counts: number[]) =>
	counts.map((count) => ({ weightG, reps: count }));

test.each([
	[30_200, '30 s'],
	[29_800, '30 s'],
	[59_700, '1 min'],
	[90_000, '1:30 min'],
	[65_000, '1:05 min'],
	[35 * MIN, '35 min'],
	[90 * MIN, '90 min'],
	[0, '0 s']
])('duration %i', (ms, text) => expect(durationText(ms)).toBe(text));

const time = { logType: 'time' } as const;
const walk = { logType: 'walk' } as const;

test.each([
	['3 × 10 cu 40 kg', of(reps(40_000, 10, 10, 10))],
	['1 × 10 cu 40 kg, 2 × 8 cu 45 kg', of([...reps(40_000, 10), ...reps(45_000, 8, 8)])],
	[
		'2 × 12, 1 × to failure (15)',
		of([...reps(null, 12, 12), { reps: 15, toFailure: true }], { logType: 'reps' })
	],
	['1 × to failure', of([{ reps: null, toFailure: true }], { logType: 'reps' })],
	['8, 7, 6 cu 80 kg', of(reps(80_000, 8, 7, 6))],
	['8, 8, 6 cu 80 kg', of(reps(80_000, 8, 8, 6))],
	['8, 7 cu 10 kg fără bară', { ...of(reps(10_000, 8, 7)), barCounted: false }],
	['10, 8, 10 repetări', of(reps(null, 10, 8, 10))],
	['25, 20 de repetări', of(reps(null, 25, 20))],
	['2, 1 repetări', of(reps(null, 2, 1))],
	[
		'1 × 8 cu 80 kg, 1 × to failure (6) cu 80 kg',
		of([...reps(80_000, 8), { weightG: 80_000, reps: 6, toFailure: true }])
	],
	['40 s, 30 s', of([{ durationMs: 40_000 }, { durationMs: 30_000 }], time)],
	[
		'40 s, 30 s cu 10 kg',
		of(
			[40_000, 30_000].map((durationMs) => ({ durationMs, weightG: 10_000 })),
			{ logType: 'weight_time' }
		)
	],
	[
		'3 × 30 s',
		of(
			[30_200, 29_800, 30_000].map((durationMs) => ({ durationMs })),
			time
		)
	],
	['1 × 1:30 min', of([{ durationMs: 90_000 }], time)],
	['1 × 1 min', of([{ durationMs: 60_000 }], time)],
	['1 × fără durată', of([{}], time)],
	[
		'2 × 30 s cu 12,5 kg',
		of(
			[1, 2].map(() => ({ durationMs: 30_000, weightG: 12_500 })),
			{ logType: 'weight_time' }
		)
	],
	['35 min, ușor', of([{ durationMs: 35 * MIN, pace: 'easy' }], walk)],
	[
		'35 min, ușor; 20 min, vioi',
		of(
			[
				{ durationMs: 35 * MIN, pace: 'easy' },
				{ durationMs: 20 * MIN, pace: 'brisk' }
			],
			walk
		)
	],
	['1 × fără repetări', of([{ reps: null }], { logType: 'reps' })],
	['1 × 10 cu 10 kg fără bară', { ...of(reps(10_000, 10)), barCounted: false }],
	['', of([])]
])('groups: %s', (text, whole) => expect(groupSets(whole)).toBe(text));

test('a running or deleted set is not counted', () => {
	const whole = entry({ sets: [set(), running({ id: 'b', startedAt: T + MIN })] });
	expect(groupSets(whole)).toBe('1 × 10');
	expect(groupSets(entry({ sets: [set(), set({ id: 'b', deletedAt: T })] }))).toBe('1 × 10');
});

test('the text of one set', () => {
	const first = set({ weightG: 40_000, stoppedAt: T + 35_400 });
	const second = set({ id: 'b', startedAt: T + 35_400 + 112_000 });
	const whole = entry({ logType: 'weight_reps', load: 'barbell', sets: [first, second] });
	expect(setText(whole, 0)).toBe('10 repetări · 40 kg · 0:35 · pauză 1:52');
	expect(setText(whole, 1)).toBe('10 repetări · 0:40');
	const one = (fields: Partial<LogSet>, more: Parameters<typeof entry>[0] = {}) =>
		setText(entry({ ...more, sets: [unclocked(fields)] }), 0);
	expect(one({ reps: 1 })).toBe('1 repetare');
	expect(one({ reps: 20 })).toBe('20 de repetări');
	expect(one({ reps: 15, toFailure: true })).toBe('to failure (15)');
	expect(one({ reps: null, toFailure: true })).toBe('to failure');
	expect(one({ reps: null })).toBe('fără repetări');
	expect(one({ durationMs: 35 * MIN, pace: 'easy' }, walk)).toBe('35 min · ușor');
	expect(one({ durationMs: 30_000, weightG: 12_500 }, { logType: 'weight_time' })).toBe(
		'30 s · 12,5 kg'
	);
	expect(one({}, time)).toBe('fără durată');
	expect(one({ weightG: 10_000 }, { barCounted: false })).toBe('10 repetări · 10 kg fără bară');
});

test.each([
	['2026-12-25', 'Azi'],
	['2026-12-26', 'Ieri'],
	['2026-12-27', 'Vineri'],
	['2026-12-31', 'Vineri'],
	['2027-01-01', '25 decembrie 2026'],
	['2026-12-24', '25 decembrie']
])('last time, seen on %s', (today, label) => {
	expect(lastTimeText(of(reps(40_000, 10, 10, 10)), today)).toBe(`${label}: 3 × 10 cu 40 kg`);
});

test('last time within the same year', () => {
	const whole = { ...of(reps(null, 10)), day: '2026-12-12' };
	expect(lastTimeText(whole, '2026-12-25')).toBe('12 decembrie: 1 × 10');
});

test.each([
	['3 × 8–10 · 40 kg', { targetLow: 8, targetHigh: 10, weightG: 40_000 }, {}],
	['3 × 8–10 · 25 kg fără bară', { targetLow: 8, targetHigh: 10, weightG: 25_000 }, {}, false],
	['3 × 8', { targetLow: 8, targetHigh: 8 }, { logType: 'reps' }],
	['1 × 8–10', { sets: 1, targetLow: 8, targetHigh: 10 }, { logType: 'reps' }],
	['3 × 30–45 s', { targetLow: 30, targetHigh: 45 }, { logType: 'time' }],
	[
		'2 × 8–10 pe fiecare parte · 10 kg',
		{ sets: 2, targetLow: 8, targetHigh: 10, weightG: 10_000 },
		{ eachSide: true }
	],
	['20–60 min', { sets: 1, targetLow: 1200, targetHigh: 3600 }, { logType: 'walk' }]
] as const)('an item of a plan: %s', (text, item, exercise, barCounted: boolean = true) => {
	const whole = { id: 'i', exerciseId: 'bench', sets: 3, weightG: null, ...item };
	const facts = { logType: 'weight_reps', eachSide: false, ...exercise } as const;
	expect(planItemText(whole, facts, barCounted)).toBe(text);
});
