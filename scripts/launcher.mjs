import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { isCommand, loadEnv } from './env.mjs';
import { listen } from './service.mjs';
import { recoverBuild } from './update.mjs';

/** Keeps the server alive: starts it again when it ends, and stops it when asked to. */

const PAUSES = [1000, 2000, 5000, 15_000, 60_000];
const CALM_MS = 5 * 60_000;
/** After it, a server that doesn't stop is ended hard. */
const STOP_MS = 8000;

/**
 * Writes lines with their time, into a new file when one is full. A full disk is no reason to
 * stop the app, so problems are passed over.
 * @param {string} file
 * @param {{ maxBytes?: number; keep?: number }} [options] `keep`: how many old files stay
 * @returns {(line: string) => void}
 */
export function createLog(file, { maxBytes = 1_000_000, keep = 2 } = {}) {
	return (line) => {
		const text = `${new Date().toISOString()} ${line}\n`;
		try {
			mkdirSync(dirname(file), { recursive: true });
			const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
			if (size > 0 && size + Buffer.byteLength(text) > maxBytes) {
				for (let n = keep; n > 0; n--) {
					const from = n === 1 ? file : `${file}.${n - 1}`;
					if (statSync(from, { throwIfNoEntry: false })) renameSync(from, `${file}.${n}`);
				}
			}
			appendFileSync(file, text);
		} catch {
			// There is nowhere else to say it.
		}
	};
}

/**
 * Runs `command` until somebody asks it to stop through the pipe of `dataDir`. Ends at once
 * when another launcher, or an update, has that pipe.
 * @param {{
 *   dataDir: string; command: string[]; pauses?: number[]; calmMs?: number;
 *   prepare?: () => void; signal?: AbortSignal;
 * }} options `prepare` runs before each start; when it throws, nothing starts until the next try
 */
export async function runLauncher({
	dataDir,
	command: [program, ...words],
	pauses = PAUSES,
	calmMs = CALM_MS,
	prepare,
	signal
}) {
	const log = createLog(join(dataDir, 'logs', 'homegym.log'));
	const stop = new AbortController();
	/** @type {((answer: string) => Promise<void>)[]} */
	const waiting = [];
	const close = await listen(dataDir, (word, reply) => {
		if (word === 'stop') {
			waiting.push(reply);
			stop.abort();
		} else void reply('running');
	});
	if (!close) return;
	signal?.addEventListener('abort', () => stop.abort());
	if (signal?.aborted) stop.abort();

	/** One life of the program. */
	const run = () =>
		new Promise((/** @type {(end: void) => void} */ ended) => {
			const child = spawn(program, words, {
				windowsHide: true,
				stdio: ['ignore', 'pipe', 'pipe', 'ipc']
			});
			log(`Serverul a pornit, procesul ${child.pid ?? '-'}.`);
			for (const stream of [child.stdout, child.stderr]) {
				if (stream) createInterface({ input: stream }).on('line', log);
			}
			/** @type {NodeJS.Timeout | undefined} */
			let limit;
			const end = () => {
				// It may be ending already.
				if (child.connected) child.send('stop', () => {});
				limit = setTimeout(() => child.kill('SIGKILL'), STOP_MS);
			};
			const finish = (/** @type {string} */ how) => {
				clearTimeout(limit);
				stop.signal.removeEventListener('abort', end);
				log(`Serverul s-a oprit, ${how}.`);
				ended();
			};
			child.once('error', (error) => {
				// Without a process there is no 'close'.
				if (child.pid === undefined) finish(error.message);
			});
			child.once('close', (code, killedBy) =>
				finish(killedBy ? `cu semnalul ${killedBy}` : `cu codul ${code}`)
			);
			stop.signal.addEventListener('abort', end);
			if (stop.signal.aborted) end();
		});

	let failures = 0;
	while (!stop.signal.aborted) {
		const from = performance.now();
		try {
			prepare?.();
			await run();
		} catch (error) {
			log(error instanceof Error ? error.message : String(error));
		}
		if (stop.signal.aborted) break;
		if (performance.now() - from >= calmMs) failures = 0;
		const pause = pauses[Math.min(failures, pauses.length - 1)];
		failures += 1;
		await delay(pause, undefined, { signal: stop.signal }).catch(() => {});
	}
	// The place is free before anybody hears of it. The connections still wait for their answer.
	const closed = close();
	await Promise.all(waiting.map((reply) => reply('stopped')));
	await closed;
}

if (isCommand(import.meta.url)) {
	const { root, dataDir } = loadEnv();
	const stop = new AbortController();
	// SIGHUP is also what Node makes of a closed window or a sign-out on Windows.
	for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(name, () => stop.abort());
	await runLauncher({
		dataDir,
		command: [process.execPath, join(root, 'scripts', 'start.mjs')],
		prepare: () => recoverBuild(root),
		signal: stop.signal
	});
	process.exit();
}
