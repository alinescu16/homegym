import { expect, test } from 'vitest';
import { isSuggestable, targetText, type Exercise, type ExerciseState } from './exercise.js';

type Target = Pick<Exercise, 'logType' | 'sets' | 'targetLow' | 'targetHigh' | 'eachSide'>;

const reps: Target = {
	logType: 'weight_reps',
	sets: 3,
	targetLow: 5,
	targetHigh: 8,
	eachSide: false
};

test.each<[string, Partial<Target>]>([
	['3 × 5–8 repetări', {}],
	['3 × 5 repetări', { targetHigh: 5 }],
	['3 × 1 repetare', { targetLow: 1, targetHigh: 1 }],
	['3 × 5–8 repetări pe fiecare parte', { eachSide: true }],
	['2 × 15–20 de repetări', { logType: 'reps', sets: 2, targetLow: 15, targetHigh: 20 }],
	['5–8 repetări', { sets: 1 }],
	['3 × 30–45 s', { logType: 'time', targetLow: 30, targetHigh: 45 }],
	[
		'2 × 30 s pe fiecare parte',
		{ logType: 'time', sets: 2, targetLow: 30, targetHigh: 30, eachSide: true }
	],
	['3 × 60–120 s', { logType: 'weight_time', targetLow: 60, targetHigh: 120 }],
	['120–150 s', { logType: 'time', sets: 1, targetLow: 120, targetHigh: 150 }],
	['3 × 2–3 min', { logType: 'time', targetLow: 120, targetHigh: 180 }],
	['20–60 min', { logType: 'walk', sets: 1, targetLow: 1200, targetHigh: 3600 }]
])('%s', (text, change) => {
	expect(targetText({ ...reps, ...change })).toBe(text);
});

test('only what is visible, doable and wanted is suggested', () => {
	const state: ExerciseState = {
		hidden: false,
		restS: 60,
		defaultRestS: 60,
		missing: [],
		use: 'use'
	};
	expect(isSuggestable(state)).toBe(true);
	expect(isSuggestable({ ...state, use: 'rare' })).toBe(true);
	expect(isSuggestable({ ...state, use: 'never' })).toBe(false);
	expect(isSuggestable({ ...state, hidden: true })).toBe(false);
	expect(isSuggestable({ ...state, missing: ['rack'] })).toBe(false);
});
