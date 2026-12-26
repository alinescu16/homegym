import { expect, test } from 'vitest';
import {
	buildableWeights,
	firstWeight,
	isBarCounted,
	isOneEnd,
	MAX_WEIGHT_G,
	nearestAtMost,
	platesText,
	weightOptions,
	weightsText,
	type Bars,
	type Load,
	type Plate
} from './plates.js';

const bars: Bars = {
	olympic: { weightG: 15000, maxPerEndG: null },
	z: { weightG: 7500, maxPerEndG: null },
	dumbbell: { weightG: null, maxPerEndG: null }
};
const plates: Plate[] = [
	{ weightG: 2500, count: 4 },
	{ weightG: 5000, count: 4 },
	{ weightG: 10000, count: 4 },
	{ weightG: 15000, count: 2 },
	{ weightG: 20000, count: 2 }
];
const gramsOf = (load: Load, own = bars, discs = plates) =>
	buildableWeights(load, own, discs).map((w) => w.weightG);
const perEndOf = (load: Load, grams: number) =>
	buildableWeights(load, bars, plates).find((w) => w.weightG === grams)?.perEnd;

test.each([
	['barbell', 15000, 155000, 5000],
	['zbar', 7500, 147500, 5000],
	['landmine', 0, 140000, 2500],
	['dumbbell_pair', 0, 35000, 5000],
	['dumbbell_single', 0, 140000, 5000]
] as const)('%s', (load, first, last, step) => {
	expect(gramsOf(load)).toEqual(
		Array.from({ length: (last - first) / step + 1 }, (_, i) => first + i * step)
	);
});

test('one plate in the hands is one of the sizes', () => {
	expect(gramsOf('plate')).toEqual([2500, 5000, 10000, 15000, 20000]);
	expect(gramsOf('plate', bars, [{ weightG: 5000, count: 0 }])).toEqual([0]);
	expect(perEndOf('plate', 5000)).toEqual([]);
	expect(isBarCounted('plate', bars)).toBe(true);
	expect(weightsText('plate', bars, plates)).toBe('2,5–20 kg, 5 greutăți');
});

test('plates hung without a bar: any of them together, as many as it holds', () => {
	expect(gramsOf('neckstrap').slice(0, 3)).toEqual([2500, 5000, 7500]);
	expect(gramsOf('neckstrap').at(-1)).toBe(140000);
	expect(perEndOf('neckstrap', 7500)).toEqual([5000, 2500]);
	expect(gramsOf('wristroller')).toEqual([2500, 5000, 7500, 10000, 12500, 15000, 17500]);
	const light = [1000, 2000, 5000, 10000].map((weightG) => ({ weightG, count: 1 }));
	expect(gramsOf('wristroller', bars, light)).toEqual(
		[1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13, 15, 16, 17, 18].map((kg) => kg * 1000)
	);
	expect(gramsOf('neckstrap', bars, [])).toEqual([0]);
	expect(firstWeight(buildableWeights('neckstrap', bars, light))?.weightG).toBe(1000);
	expect(isBarCounted('wristroller', bars)).toBe(true);
	expect(isOneEnd('neckstrap')).toBe(true);
	expect(weightsText('wristroller', bars, plates)).toBe('2,5–17,5 kg, din 2,5 în 2,5');
});

test('fewest plates, then the largest first', () => {
	expect(perEndOf('barbell', 45000)).toEqual([15000]);
	expect(perEndOf('barbell', 75000)).toEqual([20000, 10000]);
	expect(perEndOf('landmine', 30000)).toEqual([20000, 10000]);
	expect(perEndOf('barbell', 15000)).toEqual([]);
});

test('two 1.25 kg plates make 17.5 kg', () => {
	const more = [...plates, { weightG: 1250, count: 2 }];
	expect(gramsOf('barbell', bars, more)).toContain(17500);
	expect(buildableWeights('dumbbell_pair', bars, more)).toEqual(
		buildableWeights('dumbbell_pair', bars, plates)
	);
});

test('the limit per end holds for the bar it belongs to', () => {
	const limited = { ...bars, olympic: { weightG: 15000, maxPerEndG: 20000 } };
	expect(gramsOf('barbell', limited).at(-1)).toBe(55000);
	expect(gramsOf('landmine', limited).at(-1)).toBe(20000);
	expect(gramsOf('zbar', limited)).toEqual(gramsOf('zbar'));
});

test('without plates only the bar is left', () => {
	expect(buildableWeights('barbell', bars, [])).toEqual([{ weightG: 15000, perEnd: [] }]);
	expect(buildableWeights('none', bars, plates)).toEqual([]);
	expect(gramsOf('barbell', bars, [{ weightG: 5000, count: 1 }])).toEqual([15000]);
});

test('no weight passes the maximum', () => {
	const heavy = [50000, 40000, 30000].map((weightG) => ({ weightG, count: 12 }));
	for (const load of ['landmine', 'barbell'] as const) {
		const grams = gramsOf(load, bars, heavy);
		expect(Math.max(...grams)).toBeLessThanOrEqual(MAX_WEIGHT_G);
		expect(grams.length).toBeGreaterThan(10);
	}
	expect(gramsOf('landmine', bars, heavy).at(-1)).toBe(MAX_WEIGHT_G);
});

test('ten sizes of eight plates are quick', () => {
	const many = [500, 1000, 1250, 2000, 2500, 5000, 10000, 15000, 20000, 25000].map((weightG) => ({
		weightG,
		count: 8
	}));
	const from = performance.now();
	expect(gramsOf('landmine', bars, many).length).toBeGreaterThan(100);
	expect(performance.now() - from).toBeLessThan(200);
});

test('nearestAtMost', () => {
	const weights = buildableWeights('barbell', bars, plates);
	expect(nearestAtMost(weights, 41000)?.weightG).toBe(40000);
	expect(nearestAtMost(weights, 40000)?.weightG).toBe(40000);
	expect(nearestAtMost(weights, 10000)?.weightG).toBe(15000);
	expect(nearestAtMost(weights, 999000)?.weightG).toBe(155000);
	expect(nearestAtMost([], 40000)).toBeUndefined();
});

test('platesText', () => {
	expect(platesText([10000, 2500])).toBe('10 + 2,5 kg');
	expect(platesText([])).toBe('');
});

test('isBarCounted', () => {
	expect(isBarCounted('dumbbell_pair', bars)).toBe(false);
	expect(isBarCounted('dumbbell_single', bars)).toBe(false);
	for (const load of ['barbell', 'zbar', 'landmine', 'none'] as const) {
		expect(isBarCounted(load, bars), load).toBe(true);
	}
	const unweighed = { weightG: null, maxPerEndG: null };
	expect(isBarCounted('zbar', { ...bars, z: unweighed })).toBe(false);
	// A landmine's number never holds the bar.
	expect(isBarCounted('landmine', { ...bars, olympic: unweighed })).toBe(true);
});

test('weightOptions keeps a stored weight that cannot be built now', () => {
	const weights = buildableWeights('barbell', bars, plates);
	const options = weightOptions(weights, { barCounted: true, keepG: 42500 });
	expect(options.slice(5, 8).map((o) => o.value)).toEqual(['40000', '42500', '45000']);
	expect(options[6]).toEqual({ value: '42500', label: '42,5 kg' });

	const plain = weightOptions(weights, { barCounted: true });
	expect(plain).toHaveLength(weights.length);
	expect(weightOptions(weights, { barCounted: true, keepG: 40000 })).toEqual(plain);
	expect(weightOptions(weights, { barCounted: true, keepG: null })).toEqual(plain);
	expect(weightOptions(weights, { barCounted: true, keepG: 999000 }).at(-1)?.value).toBe('999000');
	const uncounted = weightOptions(weights, { barCounted: false, keepG: 42500 });
	expect(uncounted.every((o) => o.hint === 'fără bară')).toBe(true);
});

test.each([
	['barbell', '15–155 kg, din 5 în 5'],
	['zbar', '7,5–147,5 kg, din 5 în 5'],
	['landmine', '0–140 kg discuri, din 2,5 în 2,5'],
	['dumbbell_pair', '0–35 kg fiecare, din 5 în 5, fără bară'],
	['dumbbell_single', '0–140 kg, din 5 în 5, fără bară']
] as const)('weightsText %s', (load, text) => expect(weightsText(load, bars, plates)).toBe(text));

test('weightsText without plates and with uneven steps', () => {
	expect(weightsText('barbell', bars, [])).toBe('doar 15 kg');
	expect(weightsText('none', bars, plates)).toBe('');
	const uneven = [
		{ weightG: 1250, count: 2 },
		{ weightG: 20000, count: 2 }
	];
	expect(weightsText('barbell', bars, uneven)).toBe('15–57,5 kg, 4 greutăți');
});
