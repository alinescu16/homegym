import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/** On Linux the app may be a service of systemd, of the user, called `homegym`. */

const UNIT = 'homegym.service';

/** @param {string[]} words */
function systemctl(...words) {
	const { status, stdout, stderr } = spawnSync('systemctl', ['--user', ...words], {
		encoding: 'utf8'
	});
	return { ok: status === 0, text: (stdout ?? '').trim(), problem: (stderr ?? '').trim() };
}

/**
 * Whether the service runs the app of this folder with this DATA_DIR. Another copy of the project,
 * or a test with its own data, must never stop it.
 * @param {string} dataDir
 */
export function isUnitOf(dataDir) {
	if (process.platform !== 'linux') return false;
	const { ok, text } = systemctl('show', UNIT, '--property=WorkingDirectory', '--value');
	if (!ok || !text || !existsSync(text)) return false;
	const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
	if (realpathSync(text) !== root) return false;
	const file = join(root, '.env');
	const own = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')).DATA_DIR?.trim() : '';
	return resolve(root, own || 'data-local') === resolve(dataDir);
}

/** Also while it waits to start again after an error. */
export function isUnitActive() {
	const { text } = systemctl('show', UNIT, '--property=ActiveState', '--value');
	return !['inactive', 'failed'].includes(text);
}

/** Returns once it has started or stopped. @param {'start' | 'stop'} word */
export function tellUnit(word) {
	const { ok, problem } = systemctl(word, UNIT);
	if (ok) return;
	const done = word === 'start' ? 'pornit' : 'oprit';
	throw new Error(`Serviciul homegym nu a putut fi ${done}.${problem ? `\n${problem}` : ''}`);
}

export const UNIT_LOG = 'journalctl --user -u homegym';

/** The end of what the service wrote. */
export function unitLog() {
	const words = ['--user', '-u', UNIT, '-n', '20', '--no-pager', '-o', 'cat'];
	return (spawnSync('journalctl', words, { encoding: 'utf8' }).stdout ?? '').trimEnd();
}
