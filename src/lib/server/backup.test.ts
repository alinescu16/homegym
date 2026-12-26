import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { addDays } from '../domain/day.js';
import { TZ } from '../domain/log-fixtures.js';
import { backupsToRemove, createBackups } from './backup.js';
import { createTestDb } from './db/testing.js';

const days = (from: string, count: number, step = 1) =>
	Array.from({ length: count }, (_, index) => `homegym-${addDays(from, -index * step)}.db`);

describe('which backups go', () => {
	test('the 30 newest stay, also when days are missing', () => {
		expect(backupsToRemove(days('2026-12-25', 30, 3))).toEqual([]);
		// The last of its month stays too.
		expect(backupsToRemove(days('2026-12-25', 31))).toEqual([]);
		expect(backupsToRemove(days('2026-12-25', 32))).toEqual(['homegym-2026-11-24.db']);
	});

	test('then the last of each month, of 12 months', () => {
		const names = days('2026-12-25', 400).sort();
		const removed = backupsToRemove(names);
		const kept = names.filter((name) => !removed.includes(name));
		expect(kept).toHaveLength(42);
		expect(kept).toEqual(expect.arrayContaining(days('2026-12-25', 30)));
		expect(kept.slice(0, 12)).toContain('homegym-2026-02-28.db');
		expect(kept[0]).toBe('homegym-2025-12-31.db');
		const monthly = days('2026-12-25', 40, 40);
		expect(backupsToRemove(monthly).length).toBeLessThanOrEqual(10);
	});

	test('nothing else, ever', () => {
		const others = [
			'before-v2.db',
			'before-update.db',
			'before-restore-20261225-101010.db',
			'x.tmp',
			'homegym.db',
			'homegym-2020-01-01.db.txt',
			'my homegym-2020-01-01.db'
		];
		const daily = days('2026-12-25', 400);
		const removed = backupsToRemove([...others, ...daily]);
		expect(removed.filter((name) => !daily.includes(name))).toEqual([]);
	});
});

const DAY = 24 * 60 * 60_000;
const T = Date.parse('2026-12-25T09:00:00Z');

describe('backups', () => {
	let db: DatabaseSync;
	let dataDir: string;
	let close: () => void;
	let now: number;
	let opened: number;
	beforeEach(() => {
		({ db, dataDir, close } = createTestDb());
		now = T;
		opened = 0;
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		close();
		vi.restoreAllMocks();
	});

	const local = () => join(dataDir, 'backups');
	const files = (folder = local()) => readdirSync(folder).sort();
	const make = (backupDir?: string, tz = TZ) =>
		createBackups({
			db: () => {
				opened += 1;
				return db;
			},
			dataDir,
			tz,
			now: () => now,
			...(backupDir === undefined ? {} : { backupDir })
		});
	const put = (key: string) =>
		db.prepare(`INSERT INTO settings VALUES (?, '1')`).run(`test.${key}`);
	function keys(file: string): string[] {
		const copy = new DatabaseSync(file, { readOnly: true });
		try {
			expect(copy.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
			return copy
				.prepare(`SELECT key FROM settings WHERE key LIKE 'test.%' ORDER BY key`)
				.all()
				.map(({ key }) => String(key).slice(5));
		} finally {
			copy.close();
		}
	}

	test('one a day', async () => {
		const backups = make();
		expect(backups.status()).toEqual({ last: null, folder: local(), copy: null });
		put('a');
		mkdirSync(local());
		writeFileSync(join(local(), 'homegym.tmp'), 'left by a crash');
		await backups.ensure();
		expect(files()).toEqual(['homegym-2026-12-25.db']);
		expect(keys(join(local(), 'homegym-2026-12-25.db'))).toEqual(['a']);
		put('b');
		await backups.ensure();
		expect(keys(join(local(), 'homegym-2026-12-25.db'))).toEqual(['a']);
		now += DAY;
		await backups.ensure();
		expect(files()).toEqual(['homegym-2026-12-25.db', 'homegym-2026-12-26.db']);
		expect(keys(join(local(), 'homegym-2026-12-26.db'))).toEqual(['a', 'b']);
		const { size } = statSync(join(local(), 'homegym-2026-12-26.db'));
		expect(backups.status().last).toMatchObject({ day: '2026-12-26', bytes: size });
	});

	test('the day is that of the time zone', async () => {
		now = Date.parse('2026-12-25T22:30:00Z');
		await make().ensure();
		await make(undefined, 'UTC').ensure();
		expect(files()).toEqual(['homegym-2026-12-25.db', 'homegym-2026-12-26.db']);
	});

	test('old ones go, others stay', async () => {
		mkdirSync(local());
		for (const name of [...days('2026-12-24', 60), 'before-v2.db']) {
			writeFileSync(join(local(), name), name);
		}
		await make().ensure();
		expect(files()).toHaveLength(30 + 2 + 1);
		expect(files()).toContain('before-v2.db');
	});

	test('now: replaces that of today', async () => {
		const backups = make();
		await backups.ensure();
		put('a');
		const { last } = await backups.backUpNow();
		expect(last?.day).toBe('2026-12-25');
		expect(keys(join(local(), 'homegym-2026-12-25.db'))).toEqual(['a']);
	});

	test('two at once are one', async () => {
		const backups = make();
		await Promise.all([backups.ensure(), backups.ensure()]);
		expect(opened).toBe(1);
		await Promise.all([backups.backUpNow(), backups.backUpNow(), backups.ensure()]);
		expect(opened).toBe(2);
		expect(files()).toEqual(['homegym-2026-12-25.db']);
	});

	test('a failure keeps what there was, and only the button hears of it', async () => {
		const backups = make();
		put('a');
		await backups.ensure();
		// A folder in its place can't be replaced by the temporary file.
		mkdirSync(join(local(), 'homegym.tmp', 'x'), { recursive: true });
		await expect(backups.backUpNow()).rejects.toThrow();
		expect(keys(join(local(), 'homegym-2026-12-25.db'))).toEqual(['a']);
		now += DAY;
		await expect(backups.ensure()).resolves.toBeUndefined();
		expect(console.error).toHaveBeenCalled();
	});

	test('every hour, until stopped', async () => {
		vi.useFakeTimers();
		try {
			const backups = make();
			backups.start();
			expect(vi.getTimerCount()).toBe(1);
			await vi.advanceTimersByTimeAsync(0);
			expect(files()).toHaveLength(1);
			now += DAY;
			await vi.advanceTimersByTimeAsync(60 * 60_000);
			expect(files()).toHaveLength(2);
			backups.stop();
			expect(vi.getTimerCount()).toBe(0);
			now += DAY;
			await backups.ensure();
			expect(files()).toHaveLength(2);
		} finally {
			vi.useRealTimers();
		}
	});

	describe('a second folder', () => {
		const name = 'homegym-2026-12-25.db';
		let other: string;
		beforeEach(() => {
			other = join(dataDir, 'alt disc', 'copii');
		});

		test('has the same file, by the same rule', async () => {
			mkdirSync(other, { recursive: true });
			for (const old of [...days('2026-12-24', 60), 'poza.jpg']) {
				writeFileSync(join(other, old), old);
			}
			writeFileSync(join(other, 'homegym.tmp'), 'left by a crash');
			const backups = make(other);
			await backups.ensure();
			expect(readFileSync(join(other, name))).toEqual(readFileSync(join(local(), name)));
			expect(files(other)).toHaveLength(30 + 2 + 1);
			expect(files(other)).toContain('poza.jpg');
			const { copy } = backups.status();
			expect(copy).toMatchObject({ folder: other, error: null });
			expect(copy?.at).toEqual(expect.any(Number));
		});

		test('away, then back', async () => {
			writeFileSync(join(dataDir, 'alt disc'), 'a file, not a folder');
			const backups = make(other);
			await backups.ensure();
			expect(files()).toEqual([name]);
			const error = `Nu am putut copia în ${other}.`;
			expect(backups.status().copy).toEqual({ folder: other, at: null, error });
			expect((await backups.backUpNow()).copy?.error).toBe(error);

			rmSync(join(dataDir, 'alt disc'));
			const made = opened;
			await backups.ensure();
			expect(opened).toBe(made);
			expect(readFileSync(join(other, name))).toEqual(readFileSync(join(local(), name)));
			expect(backups.status().copy?.error).toBeNull();
		});

		test('an older copy of today is replaced, also after a restart', async () => {
			const backups = make(other);
			await backups.ensure();
			put('a');
			await backups.backUpNow();
			expect(keys(join(other, name))).toEqual(['a']);
			put('b');
			await make().backUpNow();
			// More than 2 s later, which is all that some disks tell apart.
			const later = new Date(statSync(join(local(), name)).mtimeMs + 5000);
			utimesSync(join(local(), name), later, later);
			await make(other).ensure();
			expect(keys(join(other, name))).toEqual(['a', 'b']);
		});

		test('one that hangs holds up nobody', async () => {
			const backups = createBackups({
				db: () => db,
				dataDir,
				backupDir: other,
				tz: TZ,
				now: () => now,
				copyMs: 50,
				copyFile: () => new Promise(() => {})
			});
			void backups.ensure();
			put('a');
			const { last, copy } = await backups.backUpNow();
			expect(last?.day).toBe('2026-12-25');
			expect(keys(join(local(), name))).toEqual(['a']);
			expect(copy?.error).toBe(`Nu am putut copia în ${other}.`);
		});

		test('that is the first one', async () => {
			const backups = make(`${local()}/`);
			await backups.ensure();
			expect(files()).toEqual([name]);
			expect(backups.status().copy).toBeNull();
			expect(existsSync(other)).toBe(false);
		});
	});
});
