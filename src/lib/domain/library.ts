import {
	array,
	boolean,
	check,
	flatten,
	forward,
	integer,
	is,
	maxLength,
	maxValue,
	minLength,
	minValue,
	nonEmpty,
	number,
	object,
	picklist,
	pipe,
	safeParse,
	string,
	trim,
	type GenericSchema,
	type InferOutput
} from 'valibot';
import { EQUIPMENT_IDS } from './equipment.js';
import { LEVELS, LOG_TYPES, MUSCLES, PATTERNS, REST_LIMITS_S, type Exercise } from './exercise.js';
import { LOADS } from './plates.js';

const text = pipe(string(), trim(), nonEmpty());
const count = pipe(number(), integer(), minValue(1));

const Texts = object({
	benefit: text,
	steps: pipe(array(text), minLength(1)),
	easier: text,
	harder: text
});

const Base = object({
	...Texts.entries,
	name: text,
	styles: array(text),
	gear: array(picklist(EQUIPMENT_IDS)),
	area: text,
	level: picklist(LEVELS),
	dose: text,
	hiddenByDefault: boolean()
});

const App = pipe(
	object({
		logType: picklist(LOG_TYPES),
		load: picklist(LOADS),
		eachSide: boolean(),
		sets: count,
		targetLow: count,
		targetHigh: count,
		restS: pipe(number(), integer(), minValue(REST_LIMITS_S.min), maxValue(REST_LIMITS_S.max)),
		mainMuscles: pipe(array(picklist(MUSCLES)), minLength(1), maxLength(2)),
		helpMuscles: array(picklist(MUSCLES)),
		pattern: picklist(PATTERNS),
		heavy: boolean(),
		explosive: boolean(),
		countsSets: boolean(),
		replaces: array(string())
	}),
	forward(
		check(({ targetLow, targetHigh }) => targetLow <= targetHigh),
		['targetLow']
	)
);

/**
 * The catalog, the app's own data and the Romanian texts as one list, in the
 * order of the catalog. What can't be used is left out and named in `problems`,
 * each a sentence for the console; it never throws.
 */
export function mergeLibrary(
	base: unknown,
	app: unknown,
	ro: unknown
): { exercises: Exercise[]; problems: string[] } {
	const problems: string[] = [];

	const records = (file: unknown, name: string): Map<string, unknown> => {
		if (typeof file === 'object' && file !== null && !Array.isArray(file)) {
			return new Map(Object.entries(file));
		}
		problems.push(`${name}: nu conține exerciții`);
		return new Map();
	};
	const read = <S extends GenericSchema>(
		schema: S,
		record: unknown,
		id: string,
		file: string
	): InferOutput<S> | null => {
		const result = safeParse(schema, record);
		if (result.success) return result.output;
		const { nested } = flatten(result.issues);
		const fields = Object.keys(nested ?? {}).map((path) => path.split('.')[0]);
		const what = fields.length ? `greșit: ${[...new Set(fields)].join(', ')}` : 'lipsește';
		problems.push(`${id}: ${what} în ${file}`);
		return null;
	};

	const bases = records(base, 'exercises.base.json');
	const apps = records(app, 'exercises.app.json');
	const texts = records(ro, 'exercises.ro.json');

	const readText = (id: string, hidden: boolean) => {
		// A hidden exercise may wait for its text.
		if (hidden && !is(Texts, texts.get(id))) return null;
		return read(Texts, texts.get(id), id, 'exercises.ro.json');
	};

	const exercises: Exercise[] = [];
	for (const [id, record] of bases) {
		const english = read(Base, record, id, 'exercises.base.json');
		if (!english) continue;
		const data = read(App, apps.get(id), id, 'exercises.app.json');
		if (!data) continue;
		const translated = readText(id, english.hiddenByDefault);
		exercises.push({
			id,
			...english,
			...data,
			...translated,
			textLang: translated ? 'ro' : 'en',
			easierId: null,
			harderId: null
		});
	}

	const ids = new Set(exercises.map((exercise) => exercise.id));
	const byName = new Map(exercises.map(({ id, name }) => [name.toLowerCase(), id]));
	for (const exercise of exercises) {
		// The English texts, whichever language is shown.
		const { easier, harder } = bases.get(exercise.id) as InferOutput<typeof Base>;
		exercise.easierId = byName.get(easier.trim().toLowerCase()) ?? null;
		exercise.harderId = byName.get(harder.trim().toLowerCase()) ?? null;

		const known = (id: string) => ids.has(id) && id !== exercise.id;
		const unknown = exercise.replaces.filter((id) => !known(id));
		if (unknown.length === 0) continue;
		exercise.replaces = exercise.replaces.filter(known);
		problems.push(`${exercise.id}: replaces conține ${unknown.join(', ')}`);
	}

	for (const [file, name] of [
		[apps, 'exercises.app.json'],
		[texts, 'exercises.ro.json']
	] as const) {
		for (const id of file.keys()) {
			if (!bases.has(id)) problems.push(`${id}: este în ${name}, dar nu în catalog`);
		}
	}
	return { exercises, problems };
}
