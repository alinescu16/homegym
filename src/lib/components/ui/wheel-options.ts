import type { Option } from './types.js';

/**
 * `value` if it is among the options, otherwise the nearest lower number, or
 * the lowest one. Relies on numbers standing in ascending order.
 */
export function keepOrLower(options: Option[], value: string): string {
	if (options.some((option) => option.value === value)) return value;
	const numbers = options.filter((option) => Number.isFinite(Number(option.value)));
	const lower = numbers.findLast((option) => Number(option.value) < Number(value));
	return (lower ?? numbers[0] ?? options[0])?.value ?? value;
}

/** The option whose number is exactly `typed`, otherwise the first that starts with it. */
export function matchTyped(options: Option[], typed: string): Option | undefined {
	return (
		options.find((option) => option.label.split(/\s/)[0] === typed) ??
		options.find((option) => option.label.startsWith(typed))
	);
}
