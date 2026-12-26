import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createLog, runLauncher } from './launcher.mjs';
import { holdPipe, pipePath, startService, stopService } from './service.mjs';

let dataDir: string;
let children: ChildProcess[];
beforeEach(() => {
	dataDir = mkdtempSync(join(tmpdir(), 'homegym-launcher-'));
	children = [];
});
afterEach(async () => {
	await stopService(dataDir).catch(() => {});
	for (const child of children) child.kill('SIGKILL');
	rmSync(dataDir, { recursive: true, force: true });
});

const log = () => {
	const file = join(dataDir, 'logs', 'homegym.log');
	return existsSync(file) ? readFileSync(file, 'utf8') : '';
};
const starts = () => log().match(/pornit/g)?.length ?? 0;
const until = (check: () => boolean) =>
	vi.waitFor(() => expect(check()).toBe(true), { timeout: 5000, interval: 10 });
const script = (code: string) => {
	const file = join(dataDir, 'child.mjs');
	writeFileSync(file, code);
	return [process.execPath, file];
};
/** Runs until it is told to stop. */
const POLITE = `
	console.log('hello from the child');
	process.on('message', (word) => {
		if (word !== 'stop') return;
		console.log('bye');
		process.disconnect();
		clearInterval(alive);
	});
	const alive = setInterval(() => {}, 1000);`;

describe('the launcher', () => {
	test('starts again, with pauses that grow, then stay', async () => {
		const done = runLauncher({
			dataDir,
			command: script(`console.log('hello'); process.exit(3)`),
			pauses: [10, 20, 400],
			calmMs: 60_000
		});
		await until(() => starts() >= 5);
		const times = log()
			.split('\n')
			.filter((line) => line.includes('pornit'))
			.map((line) => Date.parse(line.slice(0, 24)));
		expect(times[3] - times[2]).toBeGreaterThanOrEqual(395);
		expect(times[4] - times[3]).toBeGreaterThanOrEqual(395);
		expect(log()).toContain('hello');
		expect(log()).toMatch(/oprit.*codul 3/);
		// In the middle of a pause.
		expect(await stopService(dataDir)).toBe('stopped');
		await done;
		const before = starts();
		await new Promise((later) => setTimeout(later, 600));
		expect(starts()).toBe(before);
	});

	test('after a calm time the pauses start over', async () => {
		const done = runLauncher({
			dataDir,
			command: script(`setTimeout(() => process.exit(1), 150)`),
			pauses: [10, 60_000],
			calmMs: 100
		});
		await until(() => starts() >= 4);
		await stopService(dataDir);
		await done;
	});

	test('a program that is missing is tried again too', async () => {
		const done = runLauncher({ dataDir, command: ['/nu/exista'], pauses: [10] });
		await until(() => log().split('ENOENT').length > 3);
		await stopService(dataDir);
		await done;
	});

	test('stops the child, then itself, then says so', async () => {
		let ended = false;
		const done = runLauncher({ dataDir, command: script(POLITE), pauses: [10] }).then(() => {
			ended = true;
		});
		await until(() => log().includes('hello from the child'));
		expect(await stopService(dataDir)).toBe('stopped');
		expect(log()).toContain('bye');
		await done;
		expect(ended).toBe(true);
		expect(starts()).toBe(1);
		expect(await stopService(dataDir)).toBe('not_running');
		// The place is free at once.
		await (
			await holdPipe(dataDir)
		)();
	});

	test('one that prints without end is all in the log', async () => {
		const done = runLauncher({
			dataDir,
			command: script(
				`process.stdout.write('ș'.repeat(3) + '\\nfără rând nou'); console.error('rău');`
			),
			pauses: [60_000]
		});
		await until(() => /oprit/.test(log()));
		for (const text of ['șșș', 'fără rând nou', 'rău']) expect(log()).toContain(text);
		await stopService(dataDir);
		await done;
	});

	test('what comes before a start; when it fails, nothing starts', async () => {
		let calls = 0;
		const done = runLauncher({
			dataDir,
			command: script(POLITE),
			pauses: [10],
			prepare: () => {
				calls += 1;
				expect(starts()).toBe(0);
				if (calls === 1) throw new Error('încă ocupat');
			}
		});
		await until(() => log().includes('hello'));
		expect(calls).toBe(2);
		expect(log()).toContain('încă ocupat');
		await stopService(dataDir);
		await done;
	});

	test('only one for a folder, but one for each', async () => {
		const first = runLauncher({ dataDir, command: script(POLITE), pauses: [10] });
		await until(() => log().includes('hello'));
		await runLauncher({ dataDir, command: script(POLITE), pauses: [10] });
		expect(starts()).toBe(1);

		const other = mkdtempSync(join(tmpdir(), 'homegym-launcher-'));
		const second = runLauncher({ dataDir: other, command: script(POLITE), pauses: [10] });
		await vi.waitFor(() => expect(existsSync(join(other, 'logs', 'homegym.log'))).toBe(true));
		expect(await stopService(dataDir)).toBe('stopped');
		await first;
		expect(await stopService(other)).toBe('stopped');
		await second;
		rmSync(other, { recursive: true, force: true });
	});
});

test('the place of the launcher, held', async () => {
	const release = await holdPipe(dataDir);
	await runLauncher({ dataDir, command: script(POLITE), pauses: [10] });
	expect(starts()).toBe(0);
	await expect(holdPipe(dataDir)).rejects.toThrow('Se face deja o actualizare');
	await expect(stopService(dataDir)).rejects.toThrow('Se face deja o actualizare');
	await release();
	const done = runLauncher({ dataDir, command: script(POLITE), pauses: [10] });
	await until(() => starts() === 1);
	await expect(holdPipe(dataDir)).rejects.toThrow(
		'Aplicația e pornită. Oprește-o întâi cu npm run stop.'
	);
	await stopService(dataDir);
	await done;
});

// On Windows that is the task of the installed app, not one of this test.
test.skipIf(process.platform === 'win32')(
	'started from outside, it answers when the call returns',
	async () => {
		vi.stubEnv('PORT', '1');
		try {
			// The old one is still closing: until then a new launcher ends by itself.
			const release = await holdPipe(dataDir);
			setTimeout(() => void release(), 1500);
			await startService(dataDir);
			expect(await stopService(dataDir)).toBe('stopped');
		} finally {
			vi.unstubAllEnvs();
		}
	},
	20_000
);

test('the command itself, a second time, ends with 0', async () => {
	const env = { ...process.env, DATA_DIR: dataDir, PORT: '1' };
	const launch = () => {
		const child = spawn(process.execPath, [resolve('scripts/launcher.mjs')], {
			env,
			stdio: 'ignore'
		});
		children.push(child);
		return new Promise<number | null>((done) => child.once('exit', done));
	};
	const first = launch();
	await until(() => starts() >= 1);
	expect(await launch()).toBe(0);
	expect(await stopService(dataDir)).toBe('stopped');
	expect(await first).toBe(0);
});

test('the name of the pipe', () => {
	const linux = pipePath('/data/a', 'linux');
	expect(linux).toMatch(/^\0homegym-[0-9a-f]{12}$/);
	expect(pipePath('/data/A', 'linux')).not.toBe(linux);
	const windows = pipePath('C:\\Gym\\Data', 'win32');
	expect(windows).toMatch(/^\\\\\.\\pipe\\homegym-[0-9a-f]{12}$/);
	expect(pipePath('c:\\gym\\data', 'win32')).toBe(windows);
});

test('the log takes three files at most', () => {
	const file = join(dataDir, 'logs', 'homegym.log');
	const write = createLog(file, { maxBytes: 200 });
	for (let line = 0; line < 40; line++) write(`rândul ${line}`);
	const names = readdirSync(join(dataDir, 'logs')).sort();
	expect(names).toEqual(['homegym.log', 'homegym.log.1', 'homegym.log.2']);
	const [now, before] = names.map((name) => readFileSync(join(dataDir, 'logs', name), 'utf8'));
	expect(now).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z rândul \d+\n/);
	expect(now.trimEnd().endsWith('rândul 39')).toBe(true);
	expect(Buffer.byteLength(before)).toBeLessThanOrEqual(200);
	const last = Number(/rândul (\d+)\n$/.exec(before)![1]);
	expect(now).toContain(`rândul ${last + 1}\n`);
	// It goes on where another run has left it, and a disk problem never stops the app.
	createLog(file, { maxBytes: 200 })('încă unul');
	expect(readdirSync(join(dataDir, 'logs'))).toHaveLength(3);
	expect(() => createLog(join(file, 'x.log'))('nimic')).not.toThrow();
});
