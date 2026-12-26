import { countText, formatKg, formatKgNumber } from './format.js';

export const LOADS = [
	'barbell',
	'zbar',
	'landmine',
	'dumbbell_pair',
	'dumbbell_single',
	'plate',
	'neckstrap',
	'wristroller',
	'none'
] as const;
export type Load = (typeof LOADS)[number];
export type BarId = 'olympic' | 'z' | 'dumbbell';
export type Bars = Record<BarId, { weightG: number | null; maxPerEndG: number | null }>;
export type Plate = { weightG: number; count: number };
/** `perEnd` holds the plates of one end, the largest first. */
export type BuildableWeight = { weightG: number; perEnd: number[] };

export const MAX_WEIGHT_G = 500_000;
// These two keep the calculation quick.
export const MAX_PLATE_COUNT = 20;
export const MAX_PLATE_SIZES = 10;
/** What the settings accept, in grams. */
export const LIMITS_G = {
	bar: { min: 10, max: 50_000 },
	perEnd: { min: 100, max: 250_000 },
	plate: { min: 100, max: 50_000 }
};

/** What hangs plates, without a bar; as many grams as it holds, where its maker says so. */
const HANGING = { neckstrap: MAX_WEIGHT_G, wristroller: 18_000 };

const isHanging = (load: Load): load is keyof typeof HANGING => load in HANGING;

/** `perPlate`: how many equal plates one plate on an end takes. */
const ON_BARS: Record<
	Exclude<Load, 'plate' | 'none' | keyof typeof HANGING>,
	{ bar: BarId; ends: number; perPlate: number; barInWeight: boolean }
> = {
	barbell: { bar: 'olympic', ends: 2, perPlate: 2, barInWeight: true },
	zbar: { bar: 'z', ends: 2, perPlate: 2, barInWeight: true },
	landmine: { bar: 'olympic', ends: 1, perPlate: 1, barInWeight: false },
	dumbbell_pair: { bar: 'dumbbell', ends: 2, perPlate: 4, barInWeight: true },
	dumbbell_single: { bar: 'dumbbell', ends: 2, perPlate: 2, barInWeight: true }
};

/** Fewer plates win, then the list with the larger first difference. */
function isBetter(list: number[], than: number[]): boolean {
	if (list.length !== than.length) return list.length < than.length;
	const at = list.findIndex((grams, i) => grams !== than[i]);
	return at !== -1 && list[at] > than[at];
}

/** One plate held in the hands; nothing at all while there are no plates. */
function singlePlates(plates: Plate[]): BuildableWeight[] {
	const owned = plates.filter(({ count }) => count > 0).map(({ weightG }) => weightG);
	return (owned.length ? owned.toSorted((a, b) => a - b) : [0]).map((weightG) => ({
		weightG,
		perEnd: []
	}));
}

/** Every sum of the plates up to `maxSum`, 0 included, ascending, each with its best plates. */
function plateSums(plates: Plate[], perPlate: number, maxSum: number): BuildableWeight[] {
	let best = new Map<number, number[]>([[0, []]]);
	for (const { weightG, count } of plates.toSorted((a, b) => b.weightG - a.weightG)) {
		const usable = Math.floor(count / perPlate);
		const next = new Map(best);
		for (const [sum, list] of best) {
			for (let n = 1; n <= usable && sum + n * weightG <= maxSum; n++) {
				const known = next.get(sum + n * weightG);
				if (known && known.length < list.length + n) continue;
				const candidate = [...list, ...Array<number>(n).fill(weightG)];
				if (!known || isBetter(candidate, known)) next.set(sum + n * weightG, candidate);
			}
		}
		best = next;
	}
	return [...best].sort(([a], [b]) => a - b).map(([weightG, perEnd]) => ({ weightG, perEnd }));
}

/** Every weight the plates can make, ascending, each with its best plates. */
export function buildableWeights(load: Load, bars: Bars, plates: Plate[]): BuildableWeight[] {
	if (load === 'none') return [];
	if (load === 'plate') return singlePlates(plates);
	if (isHanging(load)) {
		const sums = plateSums(plates, 1, HANGING[load]);
		// Hung with nothing it is no weight, unless there is nothing to hang.
		return sums.length > 1 ? sums.slice(1) : sums;
	}
	const { bar, ends, perPlate, barInWeight } = ON_BARS[load];
	const barG = barInWeight ? (bars[bar].weightG ?? 0) : 0;
	const maxSum = Math.min(bars[bar].maxPerEndG ?? Infinity, (MAX_WEIGHT_G - barG) / ends);
	return plateSums(plates, perPlate, maxSum).map(({ weightG, perEnd }) => ({
		weightG: barG + ends * weightG,
		perEnd
	}));
}
/** The heaviest weight up to `grams`, or the lightest when all are heavier. */
export function nearestAtMost(
	weights: BuildableWeight[],
	grams: number
): BuildableWeight | undefined {
	return weights.findLast((weight) => weight.weightG <= grams) ?? weights[0];
}

/** Where a new exercise begins: the lightest, but a bar without a weight needs plates to be one. */
export function firstWeight(weights: BuildableWeight[]): BuildableWeight | undefined {
	return weights.find(({ weightG }) => weightG > 0) ?? weights[0];
}

/** Whether all plates are in one place, rather than the same on both ends. */
export const isOneEnd = (load: Load): boolean => load === 'landmine' || isHanging(load);

/** "10 + 2,5 kg" */
export function platesText(perEnd: number[]): string {
	return perEnd.length ? `${perEnd.map(formatKgNumber).join(' + ')} kg` : '';
}

/** False while the bar that belongs in the number has no weight. */
export function isBarCounted(load: Load, bars: Bars): boolean {
	if (load === 'none' || load === 'plate' || isHanging(load)) return true;
	const { bar, barInWeight } = ON_BARS[load];
	return !barInWeight || bars[bar].weightG !== null;
}

/** The choices of a weight wheel; `keepG` stays among them even if it can't be built now. */
export function weightOptions(
	weights: BuildableWeight[],
	{ barCounted, keepG }: { barCounted: boolean; keepG?: number | null }
): { value: string; label: string; hint?: string }[] {
	const grams = new Set(weights.map((weight) => weight.weightG));
	if (keepG != null) grams.add(keepG);
	return [...grams]
		.sort((a, b) => a - b)
		.map((g) => ({
			value: String(g),
			label: formatKg(g),
			...(barCounted ? {} : { hint: 'fără bară' })
		}));
}

/** What a load can weigh, in one line: "15–155 kg, din 5 în 5". */
export function weightsText(load: Load, bars: Bars, plates: Plate[]): string {
	const grams = buildableWeights(load, bars, plates).map((weight) => weight.weightG);
	if (grams.length === 0) return '';
	const first = grams[0];
	const last = grams[grams.length - 1];
	const unit = { landmine: 'kg discuri', dumbbell_pair: 'kg fiecare' }[load as string] ?? 'kg';
	const parts: string[] = [];
	if (grams.length === 1) {
		parts.push(`doar ${formatKgNumber(first)} ${unit}`);
	} else {
		parts.push(`${formatKgNumber(first)}–${formatKgNumber(last)} ${unit}`);
		const step = grams[1] - first;
		const even = grams.every((g, i) => g === first + i * step);
		const stepText = formatKgNumber(step);
		parts.push(
			even ? `din ${stepText} în ${stepText}` : countText(grams.length, 'greutate', 'greutăți')
		);
	}
	if (!isBarCounted(load, bars)) parts.push('fără bară');
	return parts.join(', ');
}
