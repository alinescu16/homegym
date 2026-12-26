import type { DatabaseSync } from 'node:sqlite';
import { getEnv } from '../env.js';
import { openDatabase } from './migrate.js';

export { transaction } from './migrate.js';

// On `globalThis`, so a dev reload reuses the connection.
const store = globalThis as typeof globalThis & { homegymDb?: DatabaseSync | undefined };

/** The one connection of this process; closed when the server shuts down. */
export function getDb(): DatabaseSync {
	if (!store.homegymDb) {
		const db = openDatabase(getEnv().dataDir);
		store.homegymDb = db;
		process.once('sveltekit:shutdown', () => {
			db.close();
			store.homegymDb = undefined;
		});
	}
	return store.homegymDb;
}
