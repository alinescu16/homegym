import { formatKgNumber, parseKg } from '#lib/domain/format.js';

/** Typed kilograms as grams, or the sentence that says what is wrong. */
export function readWeight(
	text: string,
	{ min, max }: { min: number; max: number }
): { grams: number } | { error: string } {
	const grams = parseKg(text);
	if (grams === null) return { error: 'Scrie un număr cu cel mult două zecimale.' };
	if (grams < min || grams > max) {
		return {
			error: `Scrie o greutate între ${formatKgNumber(min)} și ${formatKgNumber(max)} kg.`
		};
	}
	return { grams };
}
