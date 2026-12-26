import { databaseInfo, replaceDatabase } from './database.mjs';
import { fail, loadEnv, typedPath } from './env.mjs';
import { holdPipe } from './service.mjs';

const { dataDir } = loadEnv();
const file = process.argv[2];
try {
	if (!file) throw new Error('Spune și care copie: npm run restore -- <fișier.db>');
	const path = typedPath(file);
	const { sets, lastDay } = databaseInfo(path);
	// Nothing starts meanwhile, and what runs is found also when the database can't be read.
	const release = await holdPipe(dataDir);
	/** @type {string | null} */
	let saved;
	try {
		({ saved } = replaceDatabase(dataDir, path));
	} finally {
		await release();
	}
	console.log(`Am pus la loc copia ${path}.`);
	console.log(`Seturi în ea: ${sets}.${lastDay ? ` Ultima zi: ${lastDay}.` : ''}`);
	if (saved) console.log(`Ce era înainte e păstrat în ${saved}.`);
	console.log('Pornește acum aplicația cu npm run launch.');
} catch (error) {
	fail(error);
}
