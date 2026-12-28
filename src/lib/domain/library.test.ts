import { describe, expect, test } from 'vitest';
import app from '../../../data/exercises.app.json';
import base from '../../../data/exercises.base.json';
import ro from '../../../data/exercises.ro.json';
import type { Exercise } from './exercise.js';
import { mergeLibrary } from './library.js';

describe('the real files', () => {
	const { exercises, problems } = mergeLibrary(base, app, ro);
	const failing = (holds: (exercise: Exercise) => boolean) =>
		exercises.filter((exercise) => !holds(exercise)).map(({ id }) => id);

	test('merge without a problem', () => {
		expect(problems).toEqual([]);
		expect(exercises.map((e) => e.id)).toEqual(Object.keys(base));
	});

	test('have the default rest of their kind', () => {
		const rest = (e: Exercise) => {
			if (e.pattern === 'mobility') return 15;
			if (e.pattern === 'cardio' || e.mainMuscles.join() === 'pelvic') return 30;
			if (e.heavy || e.explosive) return 120;
			if (e.pattern === 'core') return 45;
			if (e.pattern === 'arms' || e.load === 'none') return 60;
			return 90;
		};
		expect(failing((e) => e.restS === rest(e))).toEqual([]);
	});

	test('count sets except for cardio and mobility', () => {
		const light = ['cardio', 'mobility'];
		expect(failing((e) => e.countsSets === !light.includes(e.pattern))).toEqual([]);
	});

	test('have a load exactly when a weight is logged, and its gear', () => {
		const gear = {
			barbell: ['bar'],
			zbar: ['zbar'],
			landmine: ['bar', 'landmine'],
			dumbbell_pair: ['dumbbells'],
			dumbbell_single: ['dumbbells'],
			plate: ['plate'],
			neckstrap: ['neckstrap', 'plate'],
			wristroller: ['wristroller', 'plate'],
			none: []
		} as const;
		expect(failing((e) => e.logType.startsWith('weight_') === (e.load !== 'none'))).toEqual([]);
		expect(failing((e) => gear[e.load].every((id) => e.gear.includes(id)))).toEqual([]);
	});

	test('link the easier and harder exercises', () => {
		const find = (id: string) => exercises.find((e) => e.id === id);
		expect(find('squat')).toMatchObject({ easierId: 'goblet', harderId: null });
		expect(exercises.filter((e) => e.easierId)).toHaveLength(64);
		expect(exercises.filter((e) => e.harderId)).toHaveLength(36);
	});
});

const BASE = {
	name: 'Push-up',
	styles: ['body'],
	gear: [] as string[],
	area: 'push',
	level: 1,
	dose: '3 × 10',
	benefit: 'Pushing strength.',
	steps: ['Lower.', 'Push.'],
	easier: 'On your knees',
	harder: 'Slower',
	hiddenByDefault: false
};
const APP = {
	logType: 'reps',
	load: 'none',
	eachSide: false,
	sets: 3,
	targetLow: 8,
	targetHigh: 12,
	restS: 60,
	mainMuscles: ['chest'],
	helpMuscles: ['triceps'],
	pattern: 'push',
	heavy: false,
	explosive: false,
	countsSets: true,
	replaces: [] as string[]
};
/** One that hangs plates from the head, for the neck. */
const NECK = {
	base: { gear: ['neckstrap', 'plate', 'bench'] },
	app: {
		logType: 'weight_reps',
		load: 'neckstrap',
		eachSide: true,
		mainMuscles: ['neck'],
		helpMuscles: [],
		pattern: 'other'
	}
};
const RO = {
	benefit: 'Forță.',
	steps: ['Coboară.', 'Împinge.'],
	easier: 'Pe genunchi',
	harder: 'Mai lent'
};

/** Three exercises; `one` gets the changes, `null` takes its record away. */
function merge(change: { base?: object; app?: object | null; ro?: object | null } = {}) {
	const three = <T extends object>(record: T, part: object | null | undefined) => ({
		...(part === null ? {} : { one: { ...record, ...part } }),
		two: record,
		three: record
	});
	const names = three(BASE, change.base);
	return mergeLibrary(
		{
			...names,
			two: { ...BASE, name: 'Wall Push-Up' },
			three: { ...BASE, name: 'Dip' }
		},
		three(APP, change.app),
		three(RO, change.ro)
	);
}
const one = (result: ReturnType<typeof merge>) => result.exercises.find((e) => e.id === 'one');

test('three good records merge in the order of the catalog', () => {
	const result = merge();
	expect(result.problems).toEqual([]);
	expect(result.exercises.map((e) => e.id)).toEqual(['one', 'two', 'three']);
	expect(one(result)).toEqual({
		...BASE,
		...APP,
		...RO,
		id: 'one',
		textLang: 'ro',
		easierId: null,
		harderId: null
	});
});

test.each<[string, Parameters<typeof merge>[0], string]>([
	['no app data', { app: null }, 'exercises.app.json'],
	['three main muscles', { app: { mainMuscles: ['chest', 'back', 'core'] } }, 'mainMuscles'],
	['no main muscle', { app: { mainMuscles: [] } }, 'mainMuscles'],
	['an unknown pattern', { app: { pattern: 'dance' } }, 'pattern'],
	['low over high', { app: { targetLow: 13 } }, 'targetLow'],
	['a field missing', { app: { restS: undefined } }, 'restS'],
	['unknown gear', { base: { gear: ['sauna'] } }, 'gear']
])('%s: left out, the others stay', (_, change, field) => {
	const result = merge(change);
	expect(result.exercises.map((e) => e.id)).toEqual(['two', 'three']);
	expect(result.problems).toHaveLength(1);
	expect(result.problems[0]).toContain('one');
	expect(result.problems[0]).toContain(field);
});

test.each(['ghost', 'one'])('replaces "%s": kept, without it', (id) => {
	const result = merge({ app: { replaces: [id, 'two'] } });
	expect(one(result)?.replaces).toEqual(['two']);
	expect(result.problems).toHaveLength(1);
	expect(result.problems[0]).toMatch(/one.*replaces/);
});

test.each<[string, object | null]>([
	['no Romanian text', null],
	['an incomplete one', { steps: [] }],
	['an empty one', { benefit: ' ' }]
])('%s: English, and a problem only when visible', (_, roChange) => {
	const visible = merge({ ro: roChange });
	expect(one(visible)).toMatchObject({ textLang: 'en', benefit: BASE.benefit, steps: BASE.steps });
	expect(visible.problems).toHaveLength(1);
	expect(visible.problems[0]).toMatch(/one.*exercises\.ro\.json/);

	const hidden = merge({ ro: roChange, base: { hiddenByDefault: true } });
	expect(one(hidden)).toMatchObject({ textLang: 'en', hiddenByDefault: true });
	expect(hidden.problems).toEqual([]);
});

test('records without an exercise in the catalog are named', () => {
	const result = mergeLibrary({ one: BASE }, { one: APP, old: APP }, { one: RO, older: RO });
	expect(result.exercises.map((e) => e.id)).toEqual(['one']);
	expect(result.problems).toHaveLength(2);
	expect(result.problems[0]).toMatch(/old.*exercises\.app\.json/);
	expect(result.problems[1]).toMatch(/older.*exercises\.ro\.json/);
});

test('a link needs the whole name, in any letter case', () => {
	expect(one(merge({ base: { easier: 'wall push-up', harder: 'DIP' } }))).toMatchObject({
		easierId: 'two',
		harderId: 'three',
		easier: RO.easier
	});
	expect(one(merge({ base: { easier: 'Wall push-up, slowly' } }))?.easierId).toBeNull();
});

test('an exercise that is left out takes no other with it', () => {
	const files = [
		{ one: { ...BASE, easier: 'Dip' }, two: { ...BASE, name: 'Dip' } },
		{ one: { ...APP, replaces: ['two'] } },
		{ one: RO, two: RO }
	] as const;
	const result = mergeLibrary(...files);
	expect(result.exercises).toMatchObject([{ id: 'one', easierId: null, replaces: [] }]);
});

test('never throws', () => {
	for (const broken of [null, undefined, 'x', [], { one: null }, { one: 3 }]) {
		expect(mergeLibrary(broken, broken, broken).exercises).toEqual([]);
		expect(mergeLibrary({ one: BASE }, { one: APP }, broken).exercises).toHaveLength(1);
	}
	expect(mergeLibrary(null, {}, {}).problems[0]).toContain('exercises.base.json');
});

test('a strap and a roller hang plates, and the neck is a muscle', () => {
	const { exercises, problems } = merge(NECK);
	expect(problems).toEqual([]);
	expect(exercises[0]).toMatchObject({ ...NECK.base, ...NECK.app });
	const roller = { ...NECK.app, load: 'wristroller', mainMuscles: ['forearms'] };
	expect(merge({ base: { gear: ['wristroller', 'plate'] }, app: roller }).problems).toEqual([]);
});
