import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importCatalog } from './catalog.mjs';

/** @param {string} name */
const data = (name) => fileURLToPath(new URL(`../data/${name}`, import.meta.url));
/** @param {string} name */
const readData = (name) => {
	/** @type {unknown} */
	const file = JSON.parse(readFileSync(data(name), 'utf8'));
	return /** @type {Record<string, unknown>} */ (file);
};

/** @param {string} title @param {string[]} ids */
function list(title, ids) {
	if (ids.length) console.log(`${title} ${ids.join(', ')}`);
}

const folder = process.argv[2];
if (folder) {
	try {
		const { added, removed, changedText } = importCatalog(
			resolve(folder),
			data('exercises.base.json')
		);
		const base = readData('exercises.base.json');
		const ids = Object.keys(base);
		console.log(`Exerciții în catalog: ${ids.length}.`);
		list('Adăugate:', added);
		list('Scoase:', removed);
		list('Verifică textele în română pentru:', changedText);
		for (const name of ['exercises.app.json', 'exercises.ro.json']) {
			const known = readData(name);
			list(
				`Lipsesc din data/${name}:`,
				ids.filter((id) => !Object.hasOwn(known, id))
			);
		}
	} catch (error) {
		console.error(`Importul nu a reușit. ${error instanceof Error ? error.message : ''}`.trim());
		process.exitCode = 1;
	}
} else {
	console.error('Spune și folderul în care e catalog.js: npm run import-catalog -- <folder>');
	process.exitCode = 1;
}
