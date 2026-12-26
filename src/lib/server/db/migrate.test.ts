import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getDb, transaction } from './index.js';
import { openDatabase, schemaVersion } from './migrate.js';
import { createTestDb } from './testing.js';

const initial = readFileSync(join(import.meta.dirname, 'migrations', '001_initial.sql'), 'utf8');
const migrationCount = readdirSync(join(import.meta.dirname, 'migrations')).length;

let dir: string;
let opened: DatabaseSync[];

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'homegym-db-'));
	opened = [];
});
afterEach(() => {
	for (const db of opened) if (db.isOpen) db.close();
	rmSync(dir, { recursive: true, force: true });
});

function open(migrations?: string[], dataDir = dir): DatabaseSync {
	const db = openDatabase(dataDir, migrations);
	opened.push(db);
	return db;
}

function names(db: DatabaseSync, type: 'table' | 'index'): string[] {
	return db
		.prepare(
			`SELECT name FROM sqlite_schema WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name`
		)
		.all(type)
		.map((row) => String(row.name));
}

describe('openDatabase', () => {
	test('a new database gets the whole schema and no backup', () => {
		const db = open();
		expect(schemaVersion(db)).toBe(migrationCount);
		expect(names(db, 'table')).toEqual([
			'advice',
			'advice_items',
			'bars',
			'entries',
			'equipment',
			'exercise_prefs',
			'plan_items',
			'plans',
			'plates',
			'sets',
			'settings'
		]);
		expect(names(db, 'index')).toEqual(
			expect.arrayContaining([
				'plans_one_per_day',
				'entries_day',
				'entries_exercise',
				'sets_entry',
				'plan_items_plan'
			])
		);
		expect(existsSync(join(dir, 'backups'))).toBe(false);
	});

	test('creates a missing data folder', () => {
		const nested = join(dir, 'a', 'b');
		open(undefined, nested);
		expect(existsSync(join(nested, 'homegym.db'))).toBe(true);
	});

	test('pragmas', () => {
		const db = open();
		expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
		expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
		expect(db.prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
		const tables = db
			.prepare('PRAGMA table_list')
			.all()
			.filter((row) => row.schema === 'main' && !String(row.name).startsWith('sqlite_'));
		expect(tables).toHaveLength(11);
		expect(tables.filter((row) => row.strict !== 1)).toEqual([]);
	});

	test('backs up before migrating, and a repeated attempt works', () => {
		const first = open([initial]);
		first.exec(`INSERT INTO settings VALUES ('a', '1')`);
		first.close();
		expect(() => open([initial, 'CREATE TABLE x (a INTEGER); BROKEN'])).toThrow();
		const db = open([initial, 'CREATE TABLE x (a INTEGER) STRICT']);
		expect(schemaVersion(db)).toBe(2);
		const backup = new DatabaseSync(join(dir, 'backups', 'before-v2.db'));
		opened.push(backup);
		expect(schemaVersion(backup)).toBe(1);
		expect(backup.prepare('SELECT value FROM settings').get()).toEqual({ value: '1' });
		expect(readdirSync(join(dir, 'backups'))).toEqual(['before-v2.db']);
	});

	test('a failed migration changes nothing', () => {
		open([initial]).close();
		expect(() => open([initial, 'CREATE TABLE x (a INTEGER); BROKEN'])).toThrow(/BROKEN/);
		const db = open([initial]);
		expect(schemaVersion(db)).toBe(1);
		expect(names(db, 'table')).not.toContain('x');
	});

	test('entries from before the mark were closed by nobody known', () => {
		const first = open([initial]);
		first.exec(`INSERT INTO entries
			(id, exercise_id, exercise_name, log_type, load, day, started_at, finished_at, created_at, updated_at)
			VALUES ('A', 'pushup', 'Push-up', 'reps', 'none', '2026-12-25', 1, 2, 1, 2)`);
		first.close();
		expect(open().prepare('SELECT finished_at, closed_by_hand FROM entries').get()).toEqual({
			finished_at: 2,
			closed_by_hand: 0
		});
	});

	test('a database from before the strap and the roller knows both, and keeps its choices', () => {
		const before = readdirSync(join(import.meta.dirname, 'migrations'))
			.sort()
			.slice(0, 4)
			.map((file) => readFileSync(join(import.meta.dirname, 'migrations', file), 'utf8'));
		const first = open(before);
		first.exec(`UPDATE equipment SET owned = 1 WHERE id = 'zbar'`);
		first.close();
		const owned = (id: string) =>
			Number(open().prepare('SELECT owned FROM equipment WHERE id = ?').get(id)!.owned);
		expect(['neckstrap', 'wristroller', 'zbar'].map(owned)).toEqual([0, 0, 1]);
	});

	test('one that was put back to an older version keeps what it says of them', () => {
		const first = open();
		first.exec(`UPDATE equipment SET owned = 1 WHERE id = 'wristroller'`);
		first.exec('PRAGMA user_version = 4');
		first.close();
		const again = open();
		expect(schemaVersion(again)).toBe(5);
		const rows = again
			.prepare(`SELECT owned FROM equipment WHERE id IN ('neckstrap', 'wristroller') ORDER BY id`)
			.all();
		expect(rows.map(({ owned }) => owned)).toEqual([0, 1]);
	});

	test('refuses a newer database', () => {
		const first = open();
		first.exec('PRAGMA user_version = 99');
		first.close();
		expect(() => openDatabase(dir)).toThrow(
			'Baza de date a fost făcută de o versiune mai nouă a aplicației. Actualizează aplicația și pornește din nou.'
		);
	});
});

test('transaction rolls back on throw and returns the value otherwise', () => {
	const db = open();
	const insert = (key: string) =>
		db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, '1');
	expect(() =>
		transaction(db, () => {
			insert('a');
			throw new Error('stop');
		})
	).toThrow('stop');
	expect(
		transaction(db, () => {
			insert('b');
			return 7;
		})
	).toBe(7);
	expect(db.prepare('SELECT key FROM settings').all()).toEqual([{ key: 'b' }]);
});

test('createTestDb gives a fresh migrated file on every call', () => {
	const first = createTestDb();
	const second = createTestDb();
	expect(first.dataDir).not.toBe(second.dataDir);
	expect(schemaVersion(first.db)).toBe(migrationCount);
	first.close();
	second.close();
	expect(existsSync(first.dataDir)).toBe(false);
});

test('getDb opens one connection per process and closes it on shutdown', () => {
	vi.stubEnv('DATA_DIR', dir);
	const db = getDb();
	opened.push(db);
	expect(getDb()).toBe(db);
	expect(existsSync(join(dir, 'homegym.db'))).toBe(true);
	process.emit('sveltekit:shutdown' as 'exit', 0);
	expect(db.isOpen).toBe(false);
	vi.unstubAllEnvs();
});
