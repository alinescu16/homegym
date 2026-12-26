import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import * as files from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { flush, renameLater, renameWithRetry } from '../../../scripts/files.mjs';
import { dayOf } from '../domain/day.js';
import { getDb } from './db/index.js';
import { getEnv } from './env.js';
import { notifyChanged } from './events.js';

/** A copy of the database each day, and one of it on another disk or computer. */

export type BackupStatus = {
	last: { day: string; at: number; bytes: number } | null;
	folder: string;
	/** Null without `BACKUP_DIR`. `at` is null until one is known to be there. */
	copy: { folder: string; at: number | null; error: string | null } | null;
};

const DAILY = /^homegym-(\d{4}-\d{2}-\d{2})\.db$/;
const TEMPORARY = 'homegym.tmp';
const KEEP_DAYS = 30;
const KEEP_MONTHS = 12;
const HOUR_MS = 60 * 60_000;
/** How long "now" waits for the other computer; the page gives up after 8 s. */
const COPY_MS = 5000;

const nameOf = (day: string) => `homegym-${day}.db`;
const newestFirst = (names: string[]) =>
	names
		.filter((name) => DAILY.test(name))
		.sort()
		.reverse();

/** Those too old, by their names. Any other file is never among them. */
export function backupsToRemove(names: string[]): string[] {
	const old = newestFirst(names).slice(KEEP_DAYS);
	const lastOfMonth = new Map<string, string>();
	for (const name of old) {
		const month = name.slice(0, 'homegym-YYYY-MM'.length);
		if (!lastOfMonth.has(month)) lastOfMonth.set(month, name);
	}
	const kept = new Set([...lastOfMonth.values()].slice(0, KEEP_MONTHS));
	return old.filter((name) => !kept.has(name));
}

/** Writes the whole database to `to`, on the disk itself, or throws. */
export function vacuumInto(db: DatabaseSync, to: string): void {
	db.prepare('VACUUM INTO ?').run(to);
	flush(to);
}

/** Through a temporary name, and never on the server's own thread: the folder may be far away. */
async function copyInto(from: string, folder: string, name: string): Promise<void> {
	const temporary = join(folder, TEMPORARY);
	await files.mkdir(folder, { recursive: true });
	await files.rm(temporary, { force: true });
	await files.copyFile(from, temporary);
	const { atime, mtime } = await files.stat(from);
	const file = await files.open(temporary, 'r+');
	try {
		await file.sync();
		// By this `isCopied` knows it again. Not every shared folder allows it.
		await file.utimes(atime, mtime).catch(() => {});
	} finally {
		await file.close();
	}
	await renameLater(temporary, join(folder, name));
}

/** Some disks keep the time only to 2 s. */
const SAME_MS = 2000;

async function isCopied(from: string, to: string): Promise<boolean> {
	const [here, there] = await Promise.all([files.stat(from), files.stat(to).catch(() => null)]);
	return there?.size === here.size && Math.abs(there.mtimeMs - here.mtimeMs) <= SAME_MS;
}

export function createBackups({
	db,
	dataDir,
	backupDir,
	tz,
	now = Date.now,
	copyMs = COPY_MS,
	copyFile = copyInto,
	onchange
}: {
	db: () => DatabaseSync;
	dataDir: string;
	backupDir?: string;
	tz: string;
	now?: () => number;
	/** For the tests of a folder that hangs. */
	copyMs?: number;
	copyFile?: typeof copyInto;
	/** After a copy came to the other folder, or didn't. */
	onchange?: () => void;
}) {
	const folder = join(dataDir, 'backups');
	const other = backupDir && relative(folder, backupDir) !== '' ? backupDir : null;
	const refusal = other && `Nu am putut copia în ${other}.`;
	const copy: { at: number | null; error: string | null } = { at: null, error: null };

	let stopped = false;
	let timer: NodeJS.Timeout | undefined;
	/** The local copy that is about to be made; whoever asks until then gets the same one. */
	let making: Promise<void> | null = null;
	let replace = false;
	/** Grows with each local copy, so that one made meanwhile is copied too. */
	let version = 0;
	/** The one last copied; those before a restart are told apart by size and time. */
	let copied = 0;
	let copying: Promise<void> | null = null;

	const today = () => dayOf(now(), tz);

	function make(): void {
		const name = nameOf(today());
		const wanted = replace || !existsSync(join(folder, name));
		making = null;
		replace = false;
		if (stopped || !wanted) return;
		mkdirSync(folder, { recursive: true });
		const temporary = join(folder, TEMPORARY);
		// VACUUM INTO refuses an existing file.
		rmSync(temporary, { force: true });
		vacuumInto(db(), temporary);
		renameWithRetry(temporary, join(folder, name));
		version += 1;
		for (const old of backupsToRemove(readdirSync(folder))) rmSync(join(folder, old));
	}

	function local(again: boolean): Promise<void> {
		replace ||= again;
		return (making ??= Promise.resolve().then(make));
	}

	async function copyAll(to: string): Promise<void> {
		let done: number;
		do {
			done = version;
			const name = nameOf(today());
			const from = join(folder, name);
			if (!existsSync(from)) return;
			if (done !== copied || !(await isCopied(from, join(to, name)))) {
				await copyFile(from, to, name);
				for (const old of backupsToRemove(await files.readdir(to))) {
					await files.rm(join(to, old));
				}
			}
			copied = done;
			copy.at = statSync(from).mtimeMs;
			copy.error = null;
		} while (done !== version && !stopped);
	}

	function remote(): Promise<void> {
		if (!other || stopped) return Promise.resolve();
		return (copying ??= copyAll(other)
			.catch((error: unknown) => {
				copy.error = refusal;
				console.error(refusal, error);
			})
			.finally(() => {
				copying = null;
				if (!stopped) onchange?.();
			}));
	}

	function status(): BackupStatus {
		const [name] = newestFirst(existsSync(folder) ? readdirSync(folder) : []);
		const file = name ? statSync(join(folder, name)) : null;
		return {
			last: file && { day: DAILY.exec(name)![1], at: file.mtimeMs, bytes: file.size },
			folder,
			copy: other === null ? null : { folder: other, ...copy }
		};
	}

	const backups = {
		/** Makes the one of today, and its copy, where they are missing. */
		async ensure(): Promise<void> {
			try {
				await local(false);
			} catch (error) {
				console.error('Nu am putut face copia de azi.', error);
			}
			await remote();
		},
		/** Makes that of today again. Throws when there is none on this disk. */
		async backUpNow(): Promise<BackupStatus> {
			await local(true);
			let limit: NodeJS.Timeout | undefined;
			const late = new Promise<'late'>((done) => {
				limit = setTimeout(() => done('late'), copyMs);
			});
			// Still under way it isn't there yet; when it arrives, the sentence goes.
			if ((await Promise.race([remote(), late])) === 'late') copy.error = refusal;
			clearTimeout(limit);
			return status();
		},
		status,
		/** Now and every hour: a laptop that sleeps would miss a time of the day. */
		start(): void {
			void backups.ensure();
			timer = setInterval(() => void backups.ensure(), HOUR_MS);
			timer.unref();
		},
		stop(): void {
			stopped = true;
			clearInterval(timer);
		}
	};
	return backups;
}

type Backups = ReturnType<typeof createBackups>;

// On `globalThis`, so a dev reload doesn't leave a second timer behind.
const store = globalThis as typeof globalThis & { homegymBackups?: Backups | undefined };

export function getBackups(): Backups {
	if (!store.homegymBackups) {
		const { dataDir, backupDir, tz } = getEnv();
		store.homegymBackups = createBackups({
			db: getDb,
			dataDir,
			tz,
			onchange: notifyChanged,
			...(backupDir ? { backupDir } : {})
		});
	}
	return store.homegymBackups;
}
