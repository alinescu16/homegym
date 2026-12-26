import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type * as Fs from 'node:fs';
import type * as FsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** What Windows says while a virus scanner holds the file, as many times as asked. */
const held = vi.hoisted(() => ({ code: 'EPERM', times: 0 }));
const hold = () => {
	if (held.times === 0) return;
	held.times -= 1;
	throw Object.assign(new Error(held.code), { code: held.code });
};
vi.mock('node:fs', async (original) => {
	const fs = await original<typeof Fs>();
	return { ...fs, renameSync: (from: string, to: string) => (hold(), fs.renameSync(from, to)) };
});
vi.mock('node:fs/promises', async (original) => {
	const fs = await original<typeof FsPromises>();
	return {
		...fs,
		rename: async (from: string, to: string) => {
			hold();
			await fs.rename(from, to);
		}
	};
});
const { renameLater, renameWithRetry } = await import('./files.mjs');

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), 'homegym-files-'));
	writeFileSync(join(folder, 'new'), 'new');
	writeFileSync(join(folder, 'old'), 'old');
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

test.each([
	['renameWithRetry', renameWithRetry],
	['renameLater', renameLater]
])('%s waits for a held file, and for nothing else', async (_, rename) => {
	const go = () => Promise.resolve().then(() => rename(join(folder, 'new'), join(folder, 'old')));
	Object.assign(held, { code: 'ENOSPC', times: 1 });
	await expect(go()).rejects.toThrow('ENOSPC');
	expect(readFileSync(join(folder, 'old'), 'utf8')).toBe('old');

	Object.assign(held, { code: 'EBUSY', times: 2 });
	await go();
	expect(readFileSync(join(folder, 'old'), 'utf8')).toBe('new');
	expect(existsSync(join(folder, 'new'))).toBe(false);
});
