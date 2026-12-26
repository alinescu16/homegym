import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

/**
 * @typedef {{
 *   name: string; styles: string[]; gear: string[]; area: string; level: number; dose: string;
 *   benefit: string; steps: string[]; easier: string; harder: string; hiddenByDefault: boolean;
 * }} BaseExercise
 */

const FIELDS = 11;

/**
 * The exercises of the catalog's source, in its order. Throws, with a Romanian
 * sentence, on anything unusable.
 * @param {string} source
 * @returns {Record<string, BaseExercise>}
 */
export function parseCatalog(source) {
	const { EX, HIDDEN } = run(source);
	if (!isRecord(EX) || Object.keys(EX).length === 0) throw new Error('EX nu conține exerciții.');
	if (!isTexts(HIDDEN)) throw new Error('HIDDEN nu este o listă de id-uri.');
	for (const id of HIDDEN) {
		if (!Object.hasOwn(EX, id)) throw new Error(`HIDDEN conține „${id}”, care nu e în EX.`);
	}
	return Object.fromEntries(
		Object.entries(EX).map(([id, row]) => [id, readRow(id, row, HIDDEN.includes(id))])
	);
}

/**
 * Writes the exercises of `<folder>/catalog.js` to `target`, whole or not at all.
 * `changedText` holds the ids whose English text is no longer the translated one.
 * @param {string} folder
 * @param {string} target
 * @returns {{ added: string[]; removed: string[]; changedText: string[] }}
 */
export function importCatalog(folder, target) {
	const next = parseCatalog(readText(join(folder, 'catalog.js')) ?? missing(folder));
	const previous = /** @type {Record<string, BaseExercise>} */ (
		parseJson(readText(target) ?? '{}')
	);
	const temporary = `${target}.tmp`;
	try {
		writeFileSync(temporary, `${JSON.stringify(next, null, '\t')}\n`);
		renameSync(temporary, target);
	} finally {
		rmSync(temporary, { force: true });
	}
	const kept = Object.keys(next).filter((id) => Object.hasOwn(previous, id));
	return {
		added: Object.keys(next).filter((id) => !Object.hasOwn(previous, id)),
		removed: Object.keys(previous).filter((id) => !Object.hasOwn(next, id)),
		changedText: kept.filter((id) => translated(next[id]) !== translated(previous[id]))
	};
}

/**
 * Runs the source where it has nothing but the language itself.
 * @param {string} source
 * @returns {{ EX?: unknown; HIDDEN?: unknown }}
 */
function run(source) {
	// The one way out of the context: `import()` rejects with an object from outside.
	if (/\bimport\b/.test(source)) throw new Error('Catalogul conține cuvântul import.');
	/** @type {unknown} */
	let text;
	const nothing = vm.createContext(emptyObject(), {
		codeGeneration: { strings: false, wasm: false },
		microtaskMode: 'afterEvaluate'
	});
	try {
		text = vm.runInContext(`${source}\n;JSON.stringify({ EX, HIDDEN })`, nothing, {
			timeout: 1000
		});
	} catch {
		// Not passed on: what is thrown inside can run code when it is read.
		throw new Error('Codul din catalog nu poate fi rulat.');
	}
	if (typeof text !== 'string') throw new Error('Catalogul nu conține date.');
	return /** @type {{ EX?: unknown; HIDDEN?: unknown }} */ (parseJson(text));
}

/**
 * @param {string} id
 * @param {unknown} row
 * @param {boolean} hiddenByDefault
 * @returns {BaseExercise}
 */
function readRow(id, row, hiddenByDefault) {
	/** @param {string} what @returns {never} */
	const refuse = (what) => {
		throw new Error(`Exercițiul „${id}”: ${what}.`);
	};
	if (!/^[a-z0-9]+$/.test(id)) refuse('id-ul poate avea doar litere mici și cifre');
	if (!Array.isArray(row) || row.length !== FIELDS) {
		return refuse(`rândul nu are ${FIELDS} câmpuri`);
	}
	/** @param {string} field @param {unknown} value */
	const text = (field, value) =>
		typeof value === 'string' && value.trim() ? value : refuse(`${field} nu este un text`);
	// The seventh, what it works, is replaced by the muscles in exercises.app.json.
	/** @type {unknown[]} */
	const fields = row;
	const [name, styles, gear, area, level, dose, , benefit, steps, easier, harder] = fields;
	if (level !== 1 && level !== 2 && level !== 3) return refuse('nivelul nu este 1, 2 sau 3');
	if (!isTexts(steps) || steps.length === 0) return refuse('pașii nu sunt o listă de texte');
	return {
		name: text('name', name),
		styles: words(text('styles', styles)),
		gear: words(text('gear', gear)).filter((piece) => piece !== 'none'),
		area: text('area', area),
		level,
		dose: text('dose', dose),
		benefit: text('benefit', benefit),
		steps,
		easier: text('easier', easier),
		harder: text('harder', harder),
		hiddenByDefault
	};
}

/** @returns {object} */
function emptyObject() {
	/** @type {unknown} */
	const empty = Object.create(null);
	return /** @type {object} */ (empty);
}

/** @param {string} text @returns {unknown} */
function parseJson(text) {
	/** @type {unknown} */
	const value = JSON.parse(text);
	return value;
}

/** @param {string} text */
const words = (text) => text.trim().split(/\s+/);

/** @param {BaseExercise} exercise */
const translated = ({ benefit, steps, easier, harder }) =>
	JSON.stringify([benefit, steps, easier, harder]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** @param {unknown} value @returns {value is string[]} */
const isTexts = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** @param {string} folder @returns {never} */
function missing(folder) {
	throw new Error(`Nu găsesc catalog.js în ${folder}.`);
}

/** @param {string} path */
function readText(path) {
	try {
		return readFileSync(path, 'utf8');
	} catch (error) {
		if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
		throw error;
	}
}
