import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from './env.mjs';
import './quiet-sqlite.mjs';

const { root, dataDir } = loadEnv();

// Without the launcher, which does it itself, nobody else puts back the build of a cut off update.
if (!process.connected && existsSync(join(root, '.updating'))) {
	const { holdPipe } = await import('./service.mjs');
	const { recoverWhenFree } = await import('./update.mjs');
	try {
		await recoverWhenFree(root, () => holdPipe(dataDir, { isStarting: true }));
	} catch (error) {
		// An update is under way: systemd tries again later.
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
}

// Started by the launcher. Windows has no signal that asks a program to close, and when the
// launcher is ended by force the lost connection says it.
if (process.connected) {
	let isStopping = false;
	const stop = () => {
		if (isStopping) return;
		isStopping = true;
		if (process.connected) process.disconnect();
		// The server's own clean stop. Before it listens for this, there is nothing to close.
		if (!process.emit('SIGTERM')) process.exit();
		// A backup on a computer that is off may still hang; the database is closed by now.
		setTimeout(() => process.exit(), 6000).unref();
	};
	process.on('message', (word) => {
		if (word === 'stop') stop();
	});
	process.once('disconnect', stop);
	// What it prints went to the launcher too.
	for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {});
}

// A URL, not a literal path: `check` would type-check the build.
const server = new URL('../build/index.js', import.meta.url);
if (existsSync(server)) {
	await import(server.href);
} else {
	console.error('Rulează întâi npm run build.');
	process.exitCode = 1;
}
