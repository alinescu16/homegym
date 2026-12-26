import { spawn } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { EntryWithSets } from '../../src/lib/domain/log';
import { expect, test } from './fixtures';
import { freePort, patch, readLog, seedEntry, send, tempDir } from './helpers';

test.setTimeout(60_000);

/** There these would reach the installed app: its task in Task Scheduler and the real Tailscale. */
const onWindows = process.platform === 'win32';

type Ran = { code: number | null; output: string };

type Place = { dataDir: string; url: string; cwd?: string };

/** One of our commands against the test's own folder and port. */
function ours(script: string, args: string[], { dataDir, url, cwd = tempDir() }: Place) {
	return {
		command: [resolve('scripts', script), ...args],
		env: {
			...process.env,
			HOST: '127.0.0.1',
			PORT: new URL(url).port,
			DATA_DIR: dataDir,
			// Set, so that nothing comes from a developer's own `.env`.
			BACKUP_DIR: '',
			MEDIA_DIR: '',
			APP_TZ: '',
			CLAUDE_PATH: resolve('tests/no-claude.mjs'),
			// npm sets it to the folder of the call.
			INIT_CWD: cwd
		}
	};
}

function run(
	script: string,
	args: string[],
	place: Place,
	more: Record<string, string> = {}
): Promise<Ran> {
	const { command, env } = ours(script, args, place);
	const child = spawn(process.execPath, command, {
		env: { ...env, ...more },
		stdio: ['ignore', 'pipe', 'pipe']
	});
	let output = '';
	child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
	child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
	return new Promise((done) => child.once('close', (code) => done({ code, output })));
}

/** All of the log, in order, as the app gives it. */
async function entries({ url, dataDir }: Place): Promise<EntryWithSets[]> {
	const db = new DatabaseSync(join(dataDir, 'homegym.db'), { readOnly: true });
	const ids = db
		.prepare('SELECT id FROM entries WHERE deleted_at IS NULL ORDER BY started_at, created_at, id')
		.all()
		.map(({ id }) => String(id));
	db.close();
	const all = await Promise.all(ids.map((id) => readLog(url, id)));
	return all.filter((entry) => entry !== null);
}

const LOG = `# Jurnal

| Date | Exercise | Sets x reps or time | Weight | Notes |
|---|---|---|---|---|
| 2026-12-01 | Push-up | 2 x 10 | - | bine |
| 2026-12-01 | Barbell bench press | 3 x 8 | 40 kg | |
| 2026-12-01 | Push-ups | to failure (15) | BW | seara |
| 02.12.2026 | Forearm plank | 2 x 45 s | | |
| 2026-12-02 | Lat pulldown la sală | 3 x 10 | 40 | |
| 2026-12-03 | Push-up | câteva | - | |
`;

test.describe('import-log', () => {
	const file = (text = LOG) => {
		const folder = tempDir();
		writeFileSync(join(folder, 'jurnal vechi.md'), text);
		return folder;
	};
	const NAME = 'jurnal vechi.md';

	test('shows, writes once, and leaves what was changed', async ({ page, server }) => {
		const cwd = file();
		const { id: openId } = await seedEntry(server.url, {
			exerciseId: 'ohp',
			startedAt: Date.now() - 60_000,
			sets: [{ reps: 5, weightG: 20_000 }]
		});
		const importLog = (...args: string[]) =>
			run('import-log.mjs', [NAME, ...args], { ...server, cwd });

		const shown = await importLog();
		expect(shown.code).toBe(0);
		expect(shown.output).toContain('+ 2026-12-01  Push-up: 2 × 10. bine');
		expect(shown.output).toContain('+ 2026-12-01  Barbell bench press: 3 × 8 cu 40 kg');
		expect(shown.output).toContain('Rândul 9: Nu cunosc exercițiul „Lat pulldown la sală”.');
		expect(shown.output).toContain('Rândul 10: Nu înțeleg seturile „câteva”.');
		expect(await entries(server)).toHaveLength(1);

		const written = await importLog('--write');
		expect(written).toMatchObject({ code: 0 });
		expect(written.output).toContain('Seturi: 8, exerciții noi: 4.');
		expect(written.output).toContain('Rândul 9:');
		const all = await entries(server);
		expect(all.map(({ day, exerciseId, sets }) => [day, exerciseId, sets.length])).toEqual([
			['2026-12-01', 'fullpushup', 2],
			['2026-12-01', 'bench', 3],
			['2026-12-01', 'fullpushup', 1],
			['2026-12-02', 'plank', 2],
			[expect.any(String), 'ohp', 1]
		]);
		for (const entry of all.slice(0, 4)) {
			expect(entry.finishedAt).not.toBeNull();
			for (const set of entry.sets) expect(set.startedAt).toBeNull();
		}
		expect(all[1].sets[0]).toMatchObject({ reps: 8, weightG: 40_000 });
		expect(all[2].sets[0]).toMatchObject({ reps: 15, toFailure: true });
		expect(all[4]).toMatchObject({ id: openId, finishedAt: null });

		await page.goto('/?zi=2026-12-01', { waitUntil: 'networkidle' });
		await expect(page.getByText('Barbell bench press').first()).toBeVisible();
		await page.goto('/progres', { waitUntil: 'networkidle' });
		await expect(page.getByText('Forearm plank').first()).toBeVisible();

		expect((await importLog('--write')).output).toContain('Nimic nou de adăugat.');

		const at = Date.now();
		await patch(server.url, `/api/sets/${all[0].sets[0].id}`, { at, reps: 12 });
		await patch(server.url, `/api/sets/${all[0].sets[1].id}`, { at, deletedAt: at });
		await patch(server.url, `/api/entries/${all[1].id}`, { at, deletedAt: at });
		const corrected = await entries(server);
		const again = await importLog('--write');
		expect(again.output).toContain('șters în aplicație');
		expect(again.output).toContain('Nimic nou de adăugat.');
		expect(await entries(server)).toEqual(corrected);
	});

	test('one cut off is completed by the next', async ({ server }) => {
		const cwd = file();
		await run('import-log.mjs', [NAME, '--write'], { ...server, cwd });
		const whole = await entries(server);
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
		// As if it had stopped after the first set of the second entry.
		db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
		const [first, second] = whole;
		db.prepare('DELETE FROM sets WHERE entry_id NOT IN (?, ?)').run(first.id, second.id);
		db.prepare('DELETE FROM entries WHERE id NOT IN (?, ?)').run(first.id, second.id);
		db.prepare('DELETE FROM sets WHERE entry_id = ? AND id <> ?').run(second.id, second.sets[0].id);
		db.close();
		const { code } = await run('import-log.mjs', [NAME, '--write'], { ...server, cwd });
		expect(code).toBe(0);
		const strip = (all: EntryWithSets[]) =>
			all.map(({ id, day, sets, startedAt }) => [
				id,
				day,
				startedAt,
				sets.map((set) => [set.id, set.reps, set.weightG, set.createdAt])
			]);
		expect(strip(await entries(server))).toEqual(strip(whole));
	});

	test('today stays in the order of the file', async ({ server }) => {
		const today = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Bucharest' }).format();
		const rows = ['Push-up', 'Bench dip', 'Superman'].map(
			(name) => `| ${today} | ${name} | 5 | | |`
		);
		const cwd = file(`${LOG.split('\n').slice(0, 4).join('\n')}\n${rows.join('\n')}`);
		await run('import-log.mjs', [NAME, '--write'], { ...server, cwd });
		const all = await entries(server);
		expect(all.map(({ exerciseId }) => exerciseId)).toEqual(['fullpushup', 'dip', 'superman']);
		for (const { day, startedAt } of all) {
			expect(day).toBe(today);
			expect(startedAt).toBeLessThanOrEqual(Date.now());
		}
	});

	test('nothing without a backup first', async ({ server }) => {
		const backups = join(server.dataDir, 'backups');
		await expect.poll(() => readdirSync(server.dataDir)).toContain('backups');
		await expect.poll(() => readdirSync(backups).some((name) => name.endsWith('.db'))).toBe(true);
		rmSync(backups, { recursive: true });
		writeFileSync(backups, 'a file, not a folder');
		const { code, output } = await run('import-log.mjs', [NAME, '--write'], {
			...server,
			cwd: file()
		});
		expect(code).toBe(1);
		expect(output).toContain('Nu am putut face întâi o copie, așa că nu am scris nimic.');
		expect(await entries(server)).toEqual([]);
	});

	test('nothing to read, and no app', async ({ server }) => {
		const empty = await run('import-log.mjs', [NAME], { ...server, cwd: file('# Nimic') });
		expect(empty.code).toBe(1);
		await server.stop();
		const { code, output } = await run('import-log.mjs', [NAME], { ...server, cwd: file() });
		expect(code).toBe(1);
		expect(output.trim()).toBe('Pornește întâi aplicația.');
	});
});

test.describe('under the launcher', () => {
	/** A launcher of this test alone; `kill` ends it and nothing else. */
	async function launch() {
		const dataDir = tempDir();
		const port = await freePort();
		const url = `http://127.0.0.1:${port}`;
		const { command, env } = ours('launcher.mjs', [], { dataDir, url });
		const child = spawn(process.execPath, command, { env, stdio: 'ignore' });
		const answers = async () => {
			try {
				return (await fetch(`${url}/api/health`)).ok;
			} catch {
				return false;
			}
		};
		await expect.poll(answers, { timeout: 15_000 }).toBe(true);
		const log = () => readFileSync(join(dataDir, 'logs', 'homegym.log'), 'utf8');
		return {
			dataDir,
			url,
			answers,
			log,
			serverPid: () => Number([...log().matchAll(/pornit, procesul (\d+)/g)].at(-1)![1]),
			kill: () => child.kill('SIGKILL'),
			stop: () => run('service.mjs', ['stop'], { dataDir, url })
		};
	}
	const isAlive = (pid: number) => {
		try {
			return process.kill(pid, 0);
		} catch {
			return false;
		}
	};

	test('a server killed hard is back; the stop is clean, with a page open', async () => {
		const app = await launch();
		try {
			const first = app.serverPid();
			process.kill(first, 'SIGKILL');
			await expect.poll(() => app.serverPid() !== first, { timeout: 5000 }).toBe(true);
			await expect.poll(app.answers, { timeout: 5000 }).toBe(true);
			expect(app.log()).toContain('Listening on');
			await seedEntry(app.url, {
				exerciseId: 'dip',
				startedAt: Date.now() - 1000,
				sets: [{ reps: 5 }]
			});

			const events = await fetch(`${app.url}/api/events`);
			const from = Date.now();
			expect(await app.stop()).toEqual({ code: 0, output: 'Am oprit aplicația.\n' });
			expect(Date.now() - from).toBeLessThan(5000);
			await events.body?.cancel().catch(() => {});
			expect(await app.answers()).toBe(false);
			expect(readdirSync(app.dataDir).sort()).toEqual(['backups', 'homegym.db', 'logs']);
			expect(app.log()).toMatch(/oprit, cu codul 0\./);
			expect(await app.stop()).toEqual({ code: 0, output: 'Aplicația nu era pornită.\n' });
		} finally {
			await app.stop();
		}
	});

	test('a launcher killed hard takes the server with it', async () => {
		const app = await launch();
		const pid = app.serverPid();
		app.kill();
		await expect.poll(() => isAlive(pid), { timeout: 5000 }).toBe(false);
		expect(readdirSync(app.dataDir)).not.toContain('homegym.db-wal');
	});

	test('npm run launch starts it once and says where it is', async () => {
		test.skip(onWindows, 'starts the task of the installed app');
		const dataDir = tempDir();
		const url = `http://127.0.0.1:${await freePort()}`;
		const at = { dataDir, url };
		try {
			const said = `Aplicația e pornită: ${url.replace('127.0.0.1', 'localhost')}\n`;
			expect(await run('service.mjs', ['start'], at)).toEqual({ code: 0, output: said });
			expect(await run('service.mjs', ['start'], at)).toEqual({ code: 0, output: said });
			const refused = await run('restore.mjs', [join(dataDir, 'homegym.db')], at);
			expect(refused).toMatchObject({ code: 1 });
			expect(refused.output).toContain('npm run stop');
		} finally {
			await run('service.mjs', ['stop'], at);
		}
	});
});

test('the health is asked where the app listens', async () => {
	test.skip(onWindows, 'starts the task of the installed app');
	const at = { dataDir: tempDir(), url: `http://127.0.0.1:${await freePort()}` };
	const only = { HOST: '127.0.0.2' };
	try {
		expect((await run('service.mjs', ['start'], at, only)).code).toBe(0);
	} finally {
		await run('service.mjs', ['stop'], at, only);
	}
});

test('the end of the setup: addresses, and no change to Tailscale unless asked', async ({
	server
}) => {
	test.skip(onWindows, 'finds the real Tailscale');
	const bin = tempDir();
	const port = new URL(server.url).port;
	// A stand-in that remembers what it was told to serve.
	writeFileSync(
		join(bin, 'tailscale'),
		`#!${process.execPath}
		const fs = require('node:fs');
		const words = process.argv.slice(2).join(' ');
		fs.appendFileSync(__dirname + '/calls', words + '\\n');
		const served = __dirname + '/served';
		if (words === 'status --json') {
			console.log(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'laptop.example.ts.net.' } }));
		} else if (words === 'serve status --json') {
			const Proxy = 'http://127.0.0.1:' + (fs.existsSync(served) ? fs.readFileSync(served, 'utf8') : '1');
			console.log(JSON.stringify({ Web: { x: { Handlers: { '/': { Proxy } } } } }));
		} else if (words.startsWith('serve --bg ')) fs.writeFileSync(served, words.split(' ')[2]);`,
		{ mode: 0o755 }
	);
	writeFileSync(join(bin, 'package.json'), '{ "type": "commonjs" }');
	const setup = (...words: string[]) =>
		run('setup.mjs', words, server, { PATH: `${bin}:${process.env.PATH}` });
	const finish = (...words: string[]) => setup('finish', ...words);

	const first = await finish();
	expect(first.code).toBe(0);
	expect(first.output).toContain(`http://localhost:${port}`);
	expect(first.output).toContain(`    tailscale serve --bg ${port}\n`);
	expect(readFileSync(join(bin, 'calls'), 'utf8')).not.toContain('--bg');

	const second = await finish('--tailscale');
	expect(second.output).toContain('Pe telefon și pe tabletă: https://laptop.example.ts.net');
	expect(second.output).not.toContain('--bg');
	expect((await finish()).output).toContain('Pe telefon și pe tabletă:');
	expect(await setup('address')).toEqual({
		code: 0,
		output: 'Pe telefon și pe tabletă: https://laptop.example.ts.net\n'
	});
	expect(readFileSync(join(bin, 'calls'), 'utf8').match(/--bg/g)).toHaveLength(1);
});

test('a server without the launcher is left to who started it', async ({ server }) => {
	const { code, output } = await run('service.mjs', ['stop'], server);
	expect(code).toBe(1);
	expect(output).toContain('din altă fereastră');
	expect((await fetch(`${server.url}/api/health`)).ok).toBe(true);
});

test('restore: every set of the backup, and the later one is kept', async ({ server }) => {
	const seed = (exerciseId: string) =>
		seedEntry(server.url, {
			exerciseId,
			startedAt: Date.now() - 60_000,
			sets: [{ reps: 8 }, { reps: 7 }],
			finished: true
		});
	await seed('dip');
	expect((await send(server.url, 'POST', '/api/backup', {})).status).toBe(200);
	const folder = join(server.dataDir, 'backups');
	const [name] = readdirSync(folder);
	const cwd = tempDir();
	cpSync(join(folder, name), join(cwd, name));
	const backedUp = await entries(server);
	await seed('fullpushup');

	const refused = await run('restore.mjs', [name], { ...server, cwd });
	expect(refused).toEqual({
		code: 1,
		output: 'Aplicația e pornită. Oprește-o întâi cu npm run stop.\n'
	});
	expect(await entries(server)).toHaveLength(2);

	await server.stop();
	const { code, output } = await run('restore.mjs', [name], { ...server, cwd });
	expect(code).toBe(0);
	expect(output).toContain('Seturi în ea: 2.');
	const saved = readdirSync(folder).find((each) => each.startsWith('before-restore-'))!;
	expect(output).toContain(saved);
	const db = new DatabaseSync(join(folder, saved), { readOnly: true });
	expect(db.prepare('SELECT COUNT(*) AS n FROM sets').get()).toEqual({ n: 4 });
	db.close();

	await server.restart();
	expect(await entries(server)).toEqual(backedUp);
	expect(readFileSync(join(cwd, name))).toEqual(readFileSync(join(folder, name)));

	expect(await run('restore.mjs', [], { ...server, cwd })).toMatchObject({ code: 1 });
});
