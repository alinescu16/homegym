import {
	closeSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	openSync,
	readdirSync,
	readSync,
	rmSync,
	statSync
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flush, renameWithRetry } from './files.mjs';
import './quiet-sqlite.mjs';

// An `import` of it is loaded, with its warning, before anything of ours runs.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

/** What SQLite keeps beside a database. Left there, they would be applied to another one. */
const BESIDE = ['-wal', '-shm', '-journal'];
const SQLITE_BUSY = 5;

export const RUNNING = 'Aplicația e pornită. Oprește-o întâi cu npm run stop.';

/**
 * The whole database, also what is only in its `-wal`, as one file that is really on the disk.
 * @param {string} from
 * @param {string} to
 */
export function copyDatabase(from, to) {
	// Opening one that is missing would make it.
	if (!existsSync(from)) throw new Error(`Nu găsesc fișierul ${from}.`);
	const temporary = `${to}.tmp`;
	// VACUUM INTO refuses an existing file.
	rmSync(temporary, { force: true });
	const db = new DatabaseSync(from, { readOnly: true, timeout: 5000 });
	try {
		db.prepare('VACUUM INTO ?').run(temporary);
	} finally {
		db.close();
	}
	flush(temporary);
	renameWithRetry(temporary, to);
}

/**
 * What a file holds. Throws a sentence unless it is a whole database of the app.
 * @param {string} file
 * @returns {{ schema: number; sets: number; lastDay: string | null }}
 */
export function databaseInfo(file) {
	if (!existsSync(file)) throw new Error(`Nu găsesc fișierul ${file}.`);
	/** @type {import('node:sqlite').DatabaseSync | undefined} */
	let db;
	try {
		db = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
		const tables = db.prepare('SELECT name FROM sqlite_schema').all();
		const names = new Set(tables.map(({ name }) => name));
		const schema = Number(db.prepare('PRAGMA user_version').get()?.user_version);
		if (schema < 1 || !['entries', 'sets', 'settings'].every((name) => names.has(name))) {
			throw new Refusal(`${file} nu e o bază de date HomeGym.`);
		}
		const [check] = db.prepare('PRAGMA integrity_check(1)').all();
		if (check.integrity_check !== 'ok') throw new Refusal(`Fișierul ${file} e stricat.`);
		const row = db
			.prepare(
				`SELECT COUNT(*) AS sets, MAX(entries.day) AS day FROM sets
				 JOIN entries ON entries.id = sets.entry_id
				 WHERE sets.deleted_at IS NULL AND entries.deleted_at IS NULL`
			)
			.get();
		return {
			schema,
			sets: Number(row?.sets),
			lastDay: typeof row?.day === 'string' ? row.day : null
		};
	} catch (error) {
		if (error instanceof Refusal) throw error;
		throw new Error(`${file} nu e o bază de date sau e stricat.`, { cause: error });
	} finally {
		db?.close();
	}
}

class Refusal extends Error {}

/** @param {string} a @param {string} b */
function isSameFile(a, b) {
	if (!existsSync(a) || !existsSync(b)) return false;
	const [one, other] = [a, b].map((path) => statSync(path, { bigint: true }));
	return one.ino === other.ino && one.dev === other.dev;
}

/** @param {string} path */
function isSqlite(path) {
	const start = Buffer.alloc(16);
	const file = openSync(path, 'r');
	try {
		readSync(file, start);
	} finally {
		closeSync(file);
	}
	return start.toString('latin1') === 'SQLite format 3\0';
}

/**
 * Puts what is in the `-wal` into the file, which only works while nobody has it open.
 * @param {string} path
 * @returns {boolean} false when it is damaged
 */
function settle(path) {
	// SQLite may throw away the `-wal` of a file that isn't one of its own.
	if (!isSqlite(path)) return false;
	/** @type {import('node:sqlite').DatabaseSync | undefined} */
	let db;
	try {
		db = new DatabaseSync(path);
		const mode = db.prepare('PRAGMA journal_mode = DELETE').get()?.journal_mode;
		if (mode !== 'delete') throw new Refusal(RUNNING);
		return true;
	} catch (error) {
		if (error instanceof Refusal) throw error;
		if (/** @type {{ errcode?: number }} */ (error).errcode === SQLITE_BUSY) {
			throw new Error(RUNNING, { cause: error });
		}
		return false;
	} finally {
		db?.close();
	}
}

/** Throws a sentence while the app, or anything else, has the database open. @param {string} dataDir */
export function checkClosed(dataDir) {
	const path = join(dataDir, 'homegym.db');
	if (existsSync(path)) settle(path);
}

/** "20261225-110503", on the clock of this computer. */
function stamp() {
	const now = new Date();
	/** @param {number} value */
	const two = (value) => String(value).padStart(2, '0');
	const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('');
	return `${day}-${[now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('')}`;
}

/**
 * A copy of the current database in `backups`, checked. One that can't be read is copied as
 * it is, with everything beside it.
 * @param {string} dataDir
 * @param {string} current
 * @param {boolean} isWhole
 */
function saveCurrent(dataDir, current, isWhole) {
	const folder = join(dataDir, 'backups');
	mkdirSync(folder, { recursive: true });
	const name = `before-restore-${stamp()}`;
	let saved = join(folder, `${name}.db`);
	for (let n = 2; existsSync(saved); n++) saved = join(folder, `${name}-${n}.db`);
	if (isWhole) {
		try {
			const { sets } = databaseInfo(current);
			copyDatabase(current, saved);
			if (databaseInfo(saved).sets === sets) return saved;
		} catch {
			// Damaged further inside: below it is copied as it is.
			rmSync(`${saved}.tmp`, { force: true });
		}
	}
	for (const end of ['', ...BESIDE]) {
		const from = current + end;
		if (!existsSync(from)) continue;
		copyFileSync(from, saved + end);
		flush(saved + end);
		if (statSync(saved + end).size !== statSync(from).size) {
			throw new Error(`Nu am putut salva ${from}. Nu am schimbat nimic.`);
		}
	}
	return saved;
}

/**
 * Puts a copy of `file` in the place of the app's database. The current one is first copied
 * to `backups`, and stays in its place until the new one takes it in a single step.
 * @param {string} dataDir
 * @param {string} file
 * @returns {{ saved: string | null }}
 */
export function replaceDatabase(dataDir, file) {
	const current = join(dataDir, 'homegym.db');
	if (isSameFile(file, current)) {
		throw new Error('Fișierul ales e chiar baza de date a aplicației. Alege o copie.');
	}
	const { schema, sets } = databaseInfo(file);
	const known = readdirSync(
		fileURLToPath(new URL('../src/lib/server/db/migrations', import.meta.url))
	).filter((name) => name.endsWith('.sql')).length;
	if (schema > known) {
		throw new Error(
			'Copia a fost făcută de o versiune mai nouă a aplicației. Actualizează întâi aplicația.'
		);
	}

	mkdirSync(dataDir, { recursive: true });
	const exists = existsSync(current);
	const isWhole = exists && settle(current);
	const next = `${current}.tmp`;
	try {
		copyDatabase(file, next);
		if (databaseInfo(next).sets !== sets) throw new Error(`Nu am putut copia ${file}.`);
		const saved = exists ? saveCurrent(dataDir, current, isWhole) : null;
		for (const end of BESIDE) rmSync(current + end, { force: true });
		renameWithRetry(next, current);
		return { saved };
	} catch (error) {
		rmSync(next, { force: true });
		throw error;
	}
}
