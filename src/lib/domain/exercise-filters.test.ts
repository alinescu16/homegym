import { expect, test } from 'vitest';
import type { ExerciseSummary } from './exercise.js';
import {
	DEFAULT_FILTERS,
	filterExercises,
	filtersFromParams,
	filtersToQuery,
	normalize,
	type ExerciseFilters
} from './exercise-filters.js';

function exercise(id: string, name: string, part: Partial<ExerciseSummary> = {}): ExerciseSummary {
	return {
		id,
		name,
		styles: ['fit'],
		gear: [],
		area: 'push',
		level: 1,
		logType: 'reps',
		load: 'none',
		eachSide: false,
		sets: 3,
		targetLow: 8,
		targetHigh: 12,
		restS: 60,
		defaultRestS: 60,
		mainMuscles: ['chest'],
		helpMuscles: [],
		pattern: 'push',
		heavy: false,
		explosive: false,
		countsSets: true,
		replaces: [],
		hidden: false,
		missing: [],
		use: 'use',
		...part
	};
}

const ALL = [
	exercise('pushup', 'Push-up', { mainMuscles: ['chest', 'triceps'] }),
	exercise('wallpushup', 'Wall push-up'),
	exercise('ohp', 'Overhead press', {
		gear: ['bar'],
		mainMuscles: ['shoulders'],
		helpMuscles: ['chest'],
		level: 2
	}),
	exercise('squat', 'Barbell back squat', {
		gear: ['bar', 'rack'],
		mainMuscles: ['quads', 'glutes'],
		level: 3,
		missing: ['rack']
	}),
	exercise('goblet', 'Landmine goblet squat', {
		gear: ['bar', 'landmine'],
		mainMuscles: ['quads', 'glutes']
	}),
	exercise('trxrow', 'TRX row', { gear: ['trx'], mainMuscles: ['back'], use: 'never' }),
	exercise('plank', 'Plank', { mainMuscles: ['core'] }),
	exercise('wristcurl', 'Wrist curl', { gear: ['dumbbells'], mainMuscles: ['forearms'] }),
	exercise('back', 'Chest opener', { mainMuscles: ['back'] }),
	exercise('calf', 'Calf stretch', { mainMuscles: ['calves'], hidden: true }),
	exercise('ruck', 'Ruck march', {
		gear: ['pack'],
		mainMuscles: ['quads'],
		hidden: true,
		missing: ['pack']
	})
];

const found = (filters: Partial<ExerciseFilters>) =>
	filterExercises(ALL, { ...DEFAULT_FILTERS, ...filters }).map(({ id }) => id);

test('normalize ignores case, diacritics and punctuation', () => {
	expect(normalize('Coapse (față)')).toBe('coapse fata');
	expect(normalize('ş ţ Ă Â Î')).toBe(normalize('ș ț ă â î'));
	expect(normalize('  Push-up ')).toBe('push up');
});

test('search looks at the name and the main muscles', () => {
	expect(found({ q: 'piept' })).toEqual(['pushup', 'wallpushup']);
	for (const q of ['PUSH up', 'pushup', 'push-up']) {
		expect(found({ q }), q).toEqual(['pushup', 'wallpushup']);
	}
	expect(found({ q: 'abdomen' })).toEqual(['plank']);
	expect(found({ q: 'antebrate' })).toEqual(['wristcurl']);
	expect(found({ q: 'squat landmine' })).toEqual(['goblet']);
	expect(found({ q: 'squat fesieri' })).toEqual(['goblet']);
	expect(found({ q: 'squat piept' })).toEqual([]);
	expect(found({ q: '  ' })).toEqual(found({}));
	expect(found({ q: '-' })).toEqual(found({}));
});

test('names come before muscles', () => {
	const list = [
		exercise('a', 'Archer', { mainMuscles: ['biceps'] }),
		exercise('b', 'Biceps curl', { mainMuscles: ['biceps'] })
	];
	const result = filterExercises(list, { ...DEFAULT_FILTERS, q: 'biceps' });
	expect(result.map(({ id }) => id)).toEqual(['b', 'a']);
});

test('muscle, gear and level', () => {
	expect(found({ muscle: 'chest' })).toEqual(['pushup', 'wallpushup']);
	expect(found({ muscle: 'triceps' })).toEqual(['pushup']);
	expect(found({ gear: 'none' })).toEqual(['back', 'plank', 'pushup', 'wallpushup']);
	expect(found({ gear: 'bar' })).toEqual(['ohp']);
	expect(found({ gear: 'bar', doableOnly: false })).toEqual(['squat', 'ohp']);
	expect(found({ gear: 'landmine' })).toEqual(['goblet']);
	expect(found({ level: 2 })).toEqual(['ohp']);
});

test('what cannot be done, is not wanted, or is hidden', () => {
	expect(found({})).not.toContain('squat');
	expect(found({ doableOnly: false })).toContain('squat');
	expect(found({})).toContain('trxrow');
	expect(found({ doableOnly: false })).not.toContain('calf');
	expect(found({ hiddenOnly: true })).toEqual(['calf', 'ruck']);
});

test('without a search the order is by name', () => {
	const names = filterExercises(ALL, DEFAULT_FILTERS).map(({ name }) => name);
	expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b, 'en')));
});

test('the address keeps the filters', () => {
	const all: ExerciseFilters = {
		q: 'push up & more',
		muscle: 'chest',
		gear: 'none',
		level: 3,
		doableOnly: false,
		hiddenOnly: true
	};
	for (const filters of [DEFAULT_FILTERS, all]) {
		expect(filtersFromParams(new URLSearchParams(filtersToQuery(filters)))).toEqual(filters);
	}
	expect(filtersToQuery(DEFAULT_FILTERS)).toBe('');
	expect(filtersToQuery({ ...DEFAULT_FILTERS, q: '  ' })).toBe('');
	expect(filtersToQuery({ ...DEFAULT_FILTERS, q: 'piept', doableOnly: false })).toBe(
		'?q=piept&toate=1'
	);
	expect(filtersFromParams(new URLSearchParams('?nivel=9&muschi=x&echipament=y&toate=0'))).toEqual(
		DEFAULT_FILTERS
	);
});
