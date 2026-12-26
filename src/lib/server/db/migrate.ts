import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { flush, renameWithRetry } from '../../../../scripts/files.mjs';

const files = import.meta.glob<string>('./migrations/*.sql', {
	query: '?raw',
	import: 'default',
	eager: true
});
const bundled = Object.keys(files)
	.sort()
	.map((path) => files[path]);

export function schemaVersion(db: DatabaseSync): number {
	return Number(db.prepare('PRAGMA user_version').get()!.user_version);
}

/** Opens `dataDir/homegym.db` and migrates it. Migration N is `migrations[N - 1]`. */
export function openDatabase(dataDir: string, migrations: string[] = bundled): DatabaseSync {
	mkdirSync(dataDir, { recursive: true });
	const db = new DatabaseSync(join(dataDir, 'homegym.db'));
	try {
		db.exec('PRAGMA busy_timeout = 5000');
		const from = schemaVersion(db);
		if (from > migrations.length) {
			throw new Error(
				'Baza de date a fost făcută de o versiune mai nouă a aplicației. Actualizează aplicația și pornește din nou.'
			);
		}
		db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');
		for (let version = from + 1; version <= migrations.length; version++) {
			if (from > 0) backUp(db, dataDir, version);
			transaction(db, () => {
				db.exec(migrations[version - 1]);
				db.exec(`PRAGMA user_version = ${version}`);
			});
		}
		return db;
	} catch (error) {
		db.close();
		throw error;
	}
}

/** `BEGIN IMMEDIATE`, then commit, or roll back if `run` throws. Inside another one it is part of it. */
export function transaction<T>(db: DatabaseSync, run: () => T): T {
	if (db.isTransaction) return run();
	db.exec('BEGIN IMMEDIATE');
	try {
		const result = run();
		db.exec('COMMIT');
		return result;
	} catch (error) {
		// Some errors end the transaction by themselves.
		if (db.isTransaction) db.exec('ROLLBACK');
		throw error;
	}
}

/** Copy of the database as it is before migration `version`. */
function backUp(db: DatabaseSync, dataDir: string, version: number): void {
	const folder = join(dataDir, 'backups');
	mkdirSync(folder, { recursive: true });
	const temporary = join(folder, `before-v${version}.tmp`);
	// VACUUM INTO refuses an existing file.
	rmSync(temporary, { force: true });
	db.prepare('VACUUM INTO ?').run(temporary);
	flush(temporary);
	renameWithRetry(temporary, join(folder, `before-v${version}.db`));
}
