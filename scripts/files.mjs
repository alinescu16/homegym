import { closeSync, fsyncSync, openSync, renameSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

/** Putting a file in its place safely; the server uses it too. */

/** What was written is on the disk itself after it. @param {string} path */
export function flush(path) {
	// Windows wants it open for writing.
	const file = openSync(path, 'r+');
	try {
		fsyncSync(file);
	} finally {
		closeSync(file);
	}
}

/** @param {number} ms */
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const HELD = ['EPERM', 'EBUSY', 'EACCES'];
const TRIES = 10;
const RETRY_MS = 330;

/**
 * Replaces an existing file. On Windows a virus scanner may hold a new file for a moment.
 * @param {string} from
 * @param {string} to
 */
export function renameWithRetry(from, to) {
	for (let left = TRIES - 1; ; left--) {
		try {
			return renameSync(from, to);
		} catch (error) {
			const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? '';
			if (left === 0 || !HELD.includes(code)) throw error;
			pause(RETRY_MS);
		}
	}
}

/**
 * The same without holding up the server, for a folder that may be far away.
 * @param {string} from
 * @param {string} to
 */
export async function renameLater(from, to) {
	for (let left = TRIES - 1; ; left--) {
		try {
			return await rename(from, to);
		} catch (error) {
			const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? '';
			if (left === 0 || !HELD.includes(code)) throw error;
			await delay(RETRY_MS);
		}
	}
}
