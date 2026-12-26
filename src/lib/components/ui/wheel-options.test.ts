import { expect, test } from 'vitest';
import type { Option } from './types.js';
import { keepOrLower, matchTyped } from './wheel-options.js';

const options = (pairs: [value: string, label: string][]): Option[] =>
	pairs.map(([value, label]) => ({ value, label }));

const kg = options([
	['7500', '7,5 kg'],
	['30000', '30 kg'],
	['40000', '40 kg'],
	['42500', '42,5 kg']
]);
const reps = options([
	['failure', 'to failure'],
	['1', '1'],
	['3', '3'],
	['30', '30']
]);

test('keepOrLower keeps a value that is still there', () => {
	expect(keepOrLower(kg, '40000')).toBe('40000');
	expect(keepOrLower(reps, 'failure')).toBe('failure');
});

test('keepOrLower takes the nearest lower number', () => {
	expect(keepOrLower(kg, '41000')).toBe('40000');
	expect(keepOrLower(kg, '99000')).toBe('42500');
	expect(keepOrLower(reps, '2')).toBe('1');
});

test('keepOrLower takes the lowest number when nothing is lower', () => {
	expect(keepOrLower(kg, '5000')).toBe('7500');
	expect(keepOrLower(kg, 'failure')).toBe('7500');
});

test('keepOrLower copes without numbers and without options', () => {
	expect(keepOrLower(options([['failure', 'to failure']]), '5')).toBe('failure');
	expect(keepOrLower([], '5')).toBe('5');
});

test('matchTyped prefers the exact number', () => {
	expect(matchTyped(reps, '3')?.value).toBe('3');
	expect(matchTyped(kg, '42,5')?.value).toBe('42500');
	expect(
		matchTyped(
			options([
				['30', '30'],
				['3', '3']
			]),
			'3'
		)?.value
	).toBe('3');
});

test('matchTyped falls back to the first label that starts so', () => {
	expect(matchTyped(kg, '4')?.value).toBe('40000');
	expect(matchTyped(kg, '42')?.value).toBe('42500');
	expect(matchTyped(kg, '9')).toBeUndefined();
});
