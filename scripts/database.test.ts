import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest';
import { openDatabase } from '../src/lib/server/db/migrate.js';
import { copyDatabase, databaseInfo, replaceDatabase } from './database.mjs';

const { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } = fs;

// Real, unless a test makes one of its calls fail.
vi.mock('node:fs', async (original) => {
	const real = await original<typeof fs>();
	const spied = ['renameSync', 'copyFileSync', 'rmSync', 'openSync', 'mkdirSync'] as const;
	return { ...real, ...Object.fromEntries(spied.map((name) => [name, vi.fn(real[name])])) };
});

let dir: string;
let dataDir: string;
beforeEach(() => {
	dir = fs.mkdtempSync(join(tmpdir(), 'homegym-restore-'));
	dataDir = join(dir, 'data');
});
afterEach(() => {
	vi.clearAllMocks();
	fs.rmSync(dir, { recursive: true, force: true });
});

const current = () => join(dataDir, 'homegym.db');
const backups = () => readdirSync(join(dataDir, 'backups')).sort();

/** A database of the app with one entry and these sets, closed again. */
function make(folder: string, ...setIds: string[]): string {
	const db = openDatabase(folder);
	db.exec(`INSERT INTO entries (id, exercise_id, exercise_name, log_type, load, day, started_at, created_at, updated_at)
		VALUES ('e', 'pushup', 'Push-up', 'reps', 'none', '2026-12-24', 1, 1, 1)`);
	add(db, ...setIds);
	db.close();
	return join(folder, 'homegym.db');
}
function add(db: DatabaseSync, ...ids: string[]): void {
	const insert = db.prepare(
		`INSERT INTO sets (id, entry_id, created_at, updated_at) VALUES (?, 'e', 1, 1)`
	);
	for (const id of ids) insert.run(id);
}
function sets(file: string): string[] {
	const db = new DatabaseSync(file, { readOnly: true });
	try {
		return db
			.prepare('SELECT id FROM sets ORDER BY id')
			.all()
			.map(({ id }) => String(id));
	} finally {
		db.close();
	}
}

test('a copy is one whole file, taken while the app writes', () => {
	const db = openDatabase(dataDir);
	db.exec(`INSERT INTO settings VALUES ('test', '1')`);
	const to = join(dir, 'copy.db');
	writeFileSync(to, 'an older one');
	writeFileSync(`${to}.tmp`, 'left by a crash');
	copyDatabase(current(), to);
	db.close();
	expect(databaseInfo(to)).toMatchObject({ sets: 0, lastDay: null });
	expect(readdirSync(dir).sort()).toEqual(['copy.db', 'data']);
	expect(() => copyDatabase(join(dir, 'missing.db'), to)).toThrow('Nu găsesc');
	expect(existsSync(join(dir, 'missing.db'))).toBe(false);
});

test('what a database holds', () => {
	const schema = readdirSync('src/lib/server/db/migrations').length;
	expect(databaseInfo(make(dataDir, 'a', 'b'))).toEqual({ schema, sets: 2, lastDay: '2026-12-24' });
});

describe('replacing', () => {
	test('a `-wal` left by a killed server is not applied to the copy', () => {
		make(dataDir, 'a');
		const copy = join(dir, 'copy.db');
		const child = `
			import { DatabaseSync } from 'node:sqlite';
			const db = new DatabaseSync(process.argv[1]);
			db.exec("PRAGMA journal_mode = WAL");
			const add = (id) => db.exec(\`INSERT INTO sets (id, entry_id, created_at, updated_at) VALUES ('\${id}', 'e', 1, 1)\`);
			add('b');
			db.prepare('VACUUM INTO ?').run(process.argv[2]);
			add('c');
			process.kill(process.pid, 'SIGKILL');`;
		spawnSync(process.execPath, ['--input-type=module', '-e', child, current(), copy]);
		expect(existsSync(`${current()}-wal`)).toBe(true);

		const { saved } = replaceDatabase(dataDir, copy);
		expect(sets(current())).toEqual(['a', 'b']);
		expect(backups()).toEqual([expect.stringMatching(/^before-restore-\d{8}-\d{6}\.db$/)]);
		expect(saved).toBe(join(dataDir, 'backups', backups()[0]));
		expect(sets(saved!)).toEqual(['a', 'b', 'c']);
		expect(readdirSync(dataDir).sort()).toEqual(['backups', 'homegym.db']);
	});

	test('two in the same second keep both', () => {
		make(dataDir, 'a');
		const other = make(join(dir, 'other'), 'x');
		const saved = [replaceDatabase(dataDir, other).saved, replaceDatabase(dataDir, other).saved];
		expect(saved.map((file) => sets(file!))).toEqual([['a'], ['x']]);
	});

	test('a damaged one is kept byte for byte', () => {
		mkdirSync(dataDir);
		const parts = { '': 'not a database', '-wal': 'its wal', '-shm': 'its shm' };
		for (const [end, text] of Object.entries(parts)) writeFileSync(current() + end, text);
		const { saved } = replaceDatabase(dataDir, make(join(dir, 'other'), 'x'));
		for (const [end, text] of Object.entries(parts)) {
			expect(readFileSync(saved! + end, 'utf8')).toBe(text);
		}
		expect(sets(current())).toEqual(['x']);
		expect(readdirSync(dataDir).sort()).toEqual(['backups', 'homegym.db']);
	});

	test('one damaged inside is kept too', () => {
		make(dataDir, ...Array.from({ length: 2000 }, (_, index) => `set-${index}`));
		const bytes = readFileSync(current());
		bytes.fill(0x5a, bytes.length / 2, bytes.length / 2 + 20_000);
		writeFileSync(current(), bytes);
		const { saved } = replaceDatabase(dataDir, make(join(dir, 'other'), 'x'));
		expect(readFileSync(saved!).includes('ZZZZZZZZ')).toBe(true);
		expect(sets(current())).toEqual(['x']);
	});

	test('none before', () => {
		expect(replaceDatabase(dataDir, make(join(dir, 'other'), 'x'))).toEqual({ saved: null });
		expect(sets(current())).toEqual(['x']);
	});

	test('a relative name and an older schema are fine', () => {
		make(dataDir, 'a');
		const other = make(join(dir, 'other'), 'x');
		const db = new DatabaseSync(other);
		db.exec('PRAGMA user_version = 1');
		db.close();
		replaceDatabase(dataDir, other);
		expect(databaseInfo(current()).schema).toBe(1);
	});

	test('never without a database, wherever it stops', () => {
		const other = make(join(dir, 'other'), 'x');
		let failures = 0;
		for (const name of ['renameSync', 'copyFileSync', 'rmSync', 'openSync', 'mkdirSync'] as const) {
			for (const damaged of [false, true]) {
				for (let call = 1; call < 12; call++) {
					fs.rmSync(dataDir, { recursive: true, force: true });
					if (damaged) {
						mkdirSync(dataDir);
						writeFileSync(current(), 'damaged');
						writeFileSync(`${current()}-wal`, 'its wal');
					} else make(dataDir, 'a');
					const mocked = vi.mocked(fs[name]) as unknown as Mock<(...given: unknown[]) => unknown>;
					const real = mocked.getMockImplementation()!;
					let seen = 0;
					mocked.mockImplementation((...given: unknown[]): unknown => {
						if (++seen === call) throw Object.assign(new Error('no room'), { code: 'ENOSPC' });
						return real(...given);
					});
					let failed = false;
					try {
						replaceDatabase(dataDir, other);
					} catch {
						failed = true;
					} finally {
						mocked.mockImplementation(real);
					}
					expect(seen >= call || !failed).toBe(true);
					if (failed) failures += 1;
					const text = readFileSync(current(), 'latin1');
					const kept = existsSync(join(dataDir, 'backups'))
						? backups().filter((file) => file.endsWith('.db'))
						: [];
					const isOld = damaged ? text === 'damaged' : sets(current()).join() === 'a';
					if (!isOld) {
						expect(sets(current())).toEqual(['x']);
						expect(kept).toHaveLength(1);
					}
					// Its `-wal` goes only once it has a copy.
					if (damaged && !existsSync(`${current()}-wal`)) {
						expect(readFileSync(join(dataDir, 'backups', `${kept[0]}-wal`), 'utf8')).toBe(
							'its wal'
						);
					}
				}
			}
		}
		expect(failures).toBeGreaterThan(8);
	});

	test('a file that is busy for a moment is tried again', () => {
		make(dataDir, 'a');
		const other = make(join(dir, 'other'), 'x');
		for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
			vi.mocked(fs.renameSync).mockImplementationOnce(() => {
				throw Object.assign(new Error(code), { code });
			});
			expect(() => replaceDatabase(dataDir, other)).not.toThrow();
		}
		expect(sets(current())).toEqual(['x']);
	});

	test('not while the app has it open', () => {
		make(dataDir, 'a');
		const other = make(join(dir, 'other'), 'x');
		const app = openDatabase(dataDir);
		try {
			add(app, 'b');
			expect(() => replaceDatabase(dataDir, other)).toThrow(
				'Aplicația e pornită. Oprește-o întâi cu npm run stop.'
			);
			expect(app.prepare('SELECT COUNT(*) AS n FROM sets').get()).toEqual({ n: 2 });
			expect(existsSync(join(dataDir, 'backups'))).toBe(false);
			expect(existsSync(`${current()}.tmp`)).toBe(false);
		} finally {
			app.close();
		}
	});

	describe('refused, with nothing changed', () => {
		const file = (name: string) => join(dir, name);
		const sql = (name: string, statements: string) => {
			const db = new DatabaseSync(file(name));
			db.exec(statements);
			db.close();
			return file(name);
		};
		test.each<[string, () => string, string]>([
			['missing', () => file('nu-e.db'), 'Nu găsesc fișierul'],
			['a folder', () => dir, 'nu e o bază de date'],
			[
				'garbage',
				() => {
					writeFileSync(file('x.db'), 'x'.repeat(5000));
					return file('x.db');
				},
				'nu e o bază de date'
			],
			['of something else', () => sql('x.db', 'CREATE TABLE t (a)'), 'nu e o bază de date HomeGym'],
			[
				'damaged inside',
				() => {
					const path = make(
						file('other'),
						...Array.from({ length: 2000 }, (_, index) => `set-${index}`)
					);
					const bytes = readFileSync(path);
					bytes.fill(0x5a, bytes.length / 2, bytes.length / 2 + 20_000);
					writeFileSync(path, bytes);
					return path;
				},
				'e stricat'
			],
			[
				'newer',
				() => {
					const path = make(file('other'), 'x');
					return sql(path.slice(dir.length + 1), 'PRAGMA user_version = 99');
				},
				'versiune mai nouă'
			],
			['the current one', () => current(), 'chiar baza de date'],
			['the current one, by another path', () => resolve(dataDir, '..', 'data/homegym.db'), 'chiar']
		])('%s', (_, source, sentence) => {
			make(dataDir, 'a');
			const before = readFileSync(current());
			const path = source();
			expect(() => replaceDatabase(dataDir, path)).toThrow(sentence);
			expect(readFileSync(current())).toEqual(before);
			expect(readdirSync(dataDir)).toEqual(['homegym.db']);
			expect(existsSync(file('nu-e.db'))).toBe(false);
		});
	});
});
