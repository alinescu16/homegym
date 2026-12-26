import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { RUNNING } from './database.mjs';
import { fail, isCommand, loadEnv } from './env.mjs';
import { isUnitActive, isUnitOf, tellUnit, UNIT_LOG, unitLog } from './systemd.mjs';

/**
 * Talks to the launcher through a local pipe, since Windows has no signal that asks a program
 * to close. Whoever listens on the pipe is the only one: a launcher, or an update in its place.
 * On Linux the app may be a service of systemd instead, which has no launcher.
 */

const UPDATING = 'Se face deja o actualizare. Așteaptă să se termine.';

/** @param {string} dataDir @param {NodeJS.Platform} [platform] */
export function pipePath(dataDir, platform = process.platform) {
	const isWindows = platform === 'win32';
	// There "C:\Gym" and "c:\gym" are the same folder.
	const name = isWindows ? dataDir.toLowerCase() : resolve(dataDir);
	const hash = createHash('sha256').update(name).digest('hex').slice(0, 12);
	return `${isWindows ? '\\\\.\\pipe\\' : '\0'}homegym-${hash}`;
}

/**
 * Listens for one word at a time. Null when somebody else does.
 * @param {string} dataDir
 * @param {(word: string, reply: (answer: string) => Promise<void>) => void} onword
 * @returns {Promise<(() => Promise<void>) | null>} what stops it
 */
export async function listen(dataDir, onword) {
	/** @type {Set<import('node:net').Socket>} */
	const open = new Set();
	const server = createServer((socket) => {
		open.add(socket);
		socket.on('close', () => open.delete(socket));
		// Whoever asked may be gone.
		socket.on('error', () => {});
		socket.once('data', (data) => {
			onword(data.toString().trim(), (answer) => {
				return new Promise((done) => {
					socket.once('close', () => done());
					socket.end(answer);
				});
			});
		});
	});
	const isFirst = await new Promise((/** @type {(first: boolean) => void} */ done, failed) => {
		server.once('error', (/** @type {NodeJS.ErrnoException} */ error) =>
			// Windows says EACCES when the other one belongs to another account.
			error.code === 'EADDRINUSE' || error.code === 'EACCES' ? done(false) : failed(error)
		);
		server.listen(pipePath(dataDir), () => done(true));
	});
	if (!isFirst) return null;
	return () =>
		new Promise((done) => {
			server.close(() => done());
			// Only those that never asked anything: the others wait for their answer.
			for (const socket of open) if (socket.bytesRead === 0) socket.destroy();
		});
}

/**
 * Null when nobody listens.
 * @param {string} dataDir
 * @param {string} word
 * @param {number} timeoutMs
 * @returns {Promise<string | null>}
 */
function ask(dataDir, word, timeoutMs) {
	return new Promise((done, failed) => {
		let answer = '';
		const socket = connect(pipePath(dataDir), () => socket.write(`${word}\n`));
		const limit = setTimeout(() => {
			failed(
				new Error(
					'Aplicația nu răspunde. Repornește calculatorul pe care rulează și încearcă din nou.'
				)
			);
			socket.destroy();
		}, timeoutMs);
		socket.on('data', (data) => (answer += data.toString()));
		socket.on('error', (/** @type {NodeJS.ErrnoException} */ error) => {
			clearTimeout(limit);
			if (['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE'].includes(error.code ?? '')) done(null);
			else failed(error);
		});
		socket.on('close', () => {
			clearTimeout(limit);
			done(answer || null);
		});
	});
}

/** @param {string} dataDir */
const isLaunched = async (dataDir) => (await ask(dataDir, 'ping', 5000)) === 'running';

/**
 * Returns when the server and its launcher have ended.
 * @param {string} dataDir
 * @returns {Promise<'stopped' | 'not_running'>}
 */
export async function stopService(dataDir) {
	const answer = await ask(dataDir, 'stop', 10_000);
	if (answer === 'held') throw new Error(UPDATING);
	if (isUnitOf(dataDir)) {
		const wasActive = isUnitActive();
		tellUnit('stop');
		return wasActive ? 'stopped' : 'not_running';
	}
	return answer === null ? 'not_running' : 'stopped';
}

/** How long a launcher that ends may still keep its pipe. */
const CLOSING_TRIES = 15;

/**
 * Listens in the launcher's place, so that none can start. Throws when one runs.
 * @param {string} dataDir
 * @param {{ isStarting?: boolean }} [options] `isStarting`: the service itself asks, before its server
 * @returns {Promise<() => Promise<void>>} what gives the place back
 */
export async function holdPipe(dataDir, { isStarting = false } = {}) {
	for (let left = CLOSING_TRIES; left > 0; left--) {
		const release = await listen(dataDir, (_, reply) => void reply('held'));
		if (release) {
			if (isStarting || !isUnitOf(dataDir) || !isUnitActive()) return release;
			await release();
			throw new Error(RUNNING);
		}
		const answer = await ask(dataDir, 'ping', 5000);
		if (answer === 'held') throw new Error(UPDATING);
		if (answer !== null) throw new Error(RUNNING);
		await delay(200);
	}
	throw new Error(RUNNING);
}

const START_TRIES = 3;
const SCHTASKS = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'schtasks.exe');

/** @param {string[]} words */
const task = (...words) =>
	spawnSync(SCHTASKS, [...words, '/TN', 'HomeGym'], { windowsHide: true, stdio: 'ignore' })
		.status === 0;

/** Throws a sentence where nothing could be started: on Windows that is a task of the setup. */
export function checkInstalled() {
	if (process.platform === 'win32' && !task('/Query')) {
		throw new Error('Aplicația nu e instalată aici. Rulează întâi scripts\\setup.ps1.');
	}
}

/** @param {string} dataDir */
function launch(dataDir) {
	if (process.platform === 'win32') {
		checkInstalled();
		task('/Run');
		return;
	}
	spawn(process.execPath, [fileURLToPath(new URL('launcher.mjs', import.meta.url))], {
		detached: true,
		stdio: 'ignore',
		env: { ...process.env, DATA_DIR: dataDir }
	}).unref();
}

/**
 * Returns when the launcher runs; the server itself needs a little longer.
 * @param {string} dataDir
 */
export async function startService(dataDir) {
	if (isUnitOf(dataDir)) return tellUnit('start');
	if (await isLaunched(dataDir)) return;
	// More than once: while the old one still closes, Task Scheduler passes over a start
	// without an error, and a new launcher finds its place taken.
	for (let left = START_TRIES; left > 0; left--) {
		launch(dataDir);
		for (let tries = 0; tries < 20; tries++) {
			await delay(200);
			if (await isLaunched(dataDir)) return;
		}
	}
	throw new Error('Aplicația nu a pornit. Încearcă din nou cu npm run launch.');
}

/** @param {string} address */
async function health(address) {
	try {
		const response = await fetch(`${address}/api/health`, { signal: AbortSignal.timeout(2000) });
		/** @type {unknown} */
		const body = await response.json();
		return /** @type {{ ok?: boolean; version?: string }} */ (body);
	} catch {
		return null;
	}
}

/**
 * Whether the server of this version answers in time; an older one doesn't count.
 * @param {{ address: string; version: string; timeoutMs: number }} options
 */
export async function waitForHealth({ address, version, timeoutMs }) {
	const end = Date.now() + timeoutMs;
	do {
		if ((await health(address))?.version === version) return true;
		await delay(250);
	} while (Date.now() < end);
	return false;
}

/** Of the build that is there now. @param {string} root */
export function builtVersion(root) {
	const file = join(root, 'build', 'client', '_app', 'version.json');
	/** @type {unknown} */
	const content = JSON.parse(readFileSync(file, 'utf8'));
	return /** @type {{ version: string }} */ (content).version;
}

/**
 * Throws, with the end of the log, when the server of the build that is there doesn't answer.
 * @param {{ root: string; dataDir: string; address: string }} options
 */
export async function needHealth({ root, dataDir, address }) {
	if (await waitForHealth({ address, version: builtVersion(root), timeoutMs: 60_000 })) return;
	if (isUnitOf(dataDir)) {
		throw new Error(
			`Aplicația nu răspunde. Jurnalul de erori se vede cu ${UNIT_LOG}.\n${unitLog()}`
		);
	}
	const file = join(dataDir, 'logs', 'homegym.log');
	let end = '';
	try {
		end = `\n${readFileSync(file, 'utf8').trimEnd().split('\n').slice(-20).join('\n')}`;
	} catch {
		// Nothing was written.
	}
	throw new Error(`Aplicația nu răspunde. Jurnalul de erori e în ${file}.${end}`);
}

/** @param {string | undefined} command */
async function main(command) {
	const { root, dataDir, address, port } = loadEnv();
	if (command === 'stop') {
		const isStopped = (await stopService(dataDir)) === 'stopped';
		if (!isStopped && (await health(address))?.ok) {
			throw new Error('Aplicația e pornită din altă fereastră. Închide-o acolo, cu Ctrl+C.');
		}
		console.log(isStopped ? 'Am oprit aplicația.' : 'Aplicația nu era pornită.');
	} else if (command === 'start') {
		await startService(dataDir);
		await needHealth({ root, dataDir, address });
		console.log(`Aplicația e pornită: http://localhost:${port}`);
	} else {
		throw new Error('Folosește npm run launch sau npm run stop.');
	}
}

if (isCommand(import.meta.url)) await main(process.argv[2]).catch(fail);
