import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Makes `.env` and relative folders such as DATA_DIR mean the project folder, wherever the
 * command was run, and gives what the scripts need of them; `address` is where the app answers
 * to them.
 * @returns {{ root: string; dataDir: string; address: string; port: number }}
 */
export function loadEnv() {
	const root = fileURLToPath(new URL('..', import.meta.url));
	process.chdir(root);

	// Never overrides variables that are already set.
	if (existsSync('.env')) process.loadEnvFile('.env');

	// `||=`: `HOST=` in .env is an empty string. Without a host, adapter-node
	// listens on the whole network, and an empty PORT crashes it.
	process.env.HOST ||= '127.0.0.1';
	process.env.PORT ||= '4321';
	process.env.SHUTDOWN_TIMEOUT ||= '2';

	const host = process.env.HOST.trim();
	// What stands for every address of this computer isn't one to call.
	const called = { '0.0.0.0': '127.0.0.1', '::': '::1' }[host] ?? host;

	return {
		root: resolve(root),
		dataDir: resolve(process.env.DATA_DIR?.trim() || 'data-local'),
		address: `http://${called.includes(':') ? `[${called}]` : called}:${process.env.PORT}`,
		port: Number(process.env.PORT)
	};
}

/** A path as it was typed: npm runs its scripts in the project folder, not in that of the call. */
export function typedPath(/** @type {string} */ path) {
	return resolve(process.env.INIT_CWD || process.cwd(), path);
}

/** Shows why a command stopped. @param {unknown} error */
export function fail(error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}

/**
 * Whether the file of this `import.meta.url` is the command that was started, not only imported.
 * By its name: on Windows the same path can be written in several ways.
 * @param {string} url
 */
export function isCommand(url) {
	return basename(process.argv[1] ?? '').toLowerCase() === basename(fileURLToPath(url));
}
