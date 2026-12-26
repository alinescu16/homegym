import { spawnSync } from 'node:child_process';
import {
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openDatabase } from '../src/lib/server/db/migrate.js';
import { databaseInfo } from './database.mjs';
import { nodeIsGood, servesPort, sleepMinutes, tailscaleAddress } from './setup.mjs';

test.each([
	['20.19.0', false],
	['22.16.0', false],
	['22.17.1', false],
	['22.18.0', true],
	['v22.21.1', true],
	['23.11.0', false],
	['24.0.0', true],
	['25.2.0', false],
	['26.0.0', true],
	['27.1.0', true]
])('Node %s: %s', (version, isGood) => {
	expect(nodeIsGood(version)).toBe(isGood);
});

describe('the sleep setting', () => {
	const english = (
		ac: string
	) => `Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)
  GUID Alias: SCHEME_BALANCED
  Subgroup GUID: 238c9fa8-0aad-41ed-83f4-97be242c8f20  (Sleep)
    Power Setting GUID: 29f6c1db-86da-48c5-9fdb-f2b67b1f44da  (Sleep after)
      GUID Alias: STANDBYIDLE
      Minimum Possible Setting: 0x00000000
      Maximum Possible Setting: 0xffffffff
      Possible Settings increment: 0x00000001
      Possible Settings units: Seconds
    Current AC Power Setting Index: ${ac}
    Current DC Power Setting Index: 0x0000012c
`;
	const romanian = (
		ac: string
	) => `GUID schemă de alimentare: 381b4222-f694-41f0-9685-ff5bb260df2e  (Echilibrat)
    GUID setare alimentare: 29f6c1db-86da-48c5-9fdb-f2b67b1f44da  (Repaus după)
      Setare minimă posibilă: 0x00000000
      Setare maximă posibilă: 0xffffffff
      Unități setări posibile: Secunde\r
    Index setare curentă alimentare c.a.: ${ac}\r
    Index setare curentă alimentare c.c.: 0x0000012c\r
`;
	test.each([
		[english('0x00000708'), 30],
		[romanian('0x00000708'), 30],
		[english('0x00000000'), 0],
		[romanian('0x00000000'), 0],
		[english('0x7fffffff'), 0],
		[english('0x00093a80'), 10_080],
		['', null],
		['Access denied', null],
		['only one: 0x00000708', null]
	])('%#', (output, minutes) => {
		expect(sleepMinutes(output)).toBe(minutes);
	});
});

test('the address in Tailscale', () => {
	const status = (BackendState: string, DNSName?: string) =>
		JSON.stringify({ BackendState, Self: { HostName: 'laptop', DNSName } });
	expect(tailscaleAddress(status('Running', 'laptop.example.ts.net.'))) //
		.toBe('https://laptop.example.ts.net');
	expect(tailscaleAddress(status('Stopped', 'laptop.example.ts.net.'))).toBeNull();
	expect(tailscaleAddress(status('Running', ''))).toBeNull();
	for (const broken of [status('Running'), '{}', 'null', 'nu merge', '']) {
		expect(tailscaleAddress(broken)).toBeNull();
	}
});

test('what Tailscale serves', () => {
	const serve = (Proxy: string) =>
		JSON.stringify({
			TCP: { 443: { HTTPS: true } },
			Web: { 'laptop.example.ts.net:443': { Handlers: { '/': { Proxy } } } }
		});
	expect(servesPort(serve('http://127.0.0.1:4321'), 4321)).toBe(true);
	expect(servesPort(serve('http://localhost:4321/'), 4321)).toBe(true);
	expect(servesPort(serve('http://127.0.0.1:43210'), 4321)).toBe(false);
	expect(servesPort(serve('http://127.0.0.1:3000'), 4321)).toBe(false);
	const file = JSON.stringify({ Web: { x: { Handlers: { '/': { Path: '/srv' } } } } });
	for (const other of [file, '{}', 'null', '', 'nu merge']) {
		expect(servesPort(other, 4321)).toBe(false);
	}
});

describe('check', () => {
	let root: string;
	beforeEach(() => {
		// A copy of the project's scripts, so that the real `.env` and `build` are left alone.
		root = join(mkdtempSync(join(tmpdir(), 'homegym-setup-')), 'My Gym');
		mkdirSync(join(root, 'scripts'), { recursive: true });
		for (const name of readdirSync('scripts').filter((each) => each.endsWith('.mjs'))) {
			copyFileSync(join('scripts', name), join(root, 'scripts', name));
		}
		cpSync('src/lib/server/db/migrations', join(root, 'src/lib/server/db/migrations'), {
			recursive: true
		});
		copyFileSync('.env.example', join(root, '.env.example'));
		writeFileSync(join(root, 'package.json'), '{ "type": "module" }');
	});
	afterEach(() => rmSync(join(root, '..'), { recursive: true, force: true }));

	const check = (): { status: number | null; output: string } => {
		const { DATA_DIR, ...env } = process.env;
		void DATA_DIR;
		const { status, stdout, stderr } = spawnSync(
			process.execPath,
			[join(root, 'scripts', 'setup.mjs'), 'check'],
			{ cwd: tmpdir(), env, encoding: 'utf8' }
		);
		return { status, output: stdout + stderr };
	};

	test('the first time: a new `.env`, and nothing else', () => {
		expect(check()).toMatchObject({ status: 0 });
		const made = readFileSync(join(root, '.env'), 'utf8');
		expect(made).toBe(readFileSync('.env.example', 'utf8'));
		// Nothing in it is active, so exercise pages show no video.
		expect(parseEnv(made)).toEqual({});
		expect(existsSync(join(root, 'data-local'))).toBe(false);
	});

	test('again: `.env` stays, the log is copied, a cut off build goes back', () => {
		writeFileSync(join(root, '.env'), 'DATA_DIR=./al meu');
		openDatabase(join(root, 'al meu')).close();
		mkdirSync(join(root, 'build'));
		mkdirSync(join(root, 'build-old'));
		writeFileSync(join(root, 'build-old', 'index.js'), 'old');
		writeFileSync(join(root, '.updating'), '');
		expect(check()).toMatchObject({ status: 0 });
		expect(readFileSync(join(root, '.env'), 'utf8')).toBe('DATA_DIR=./al meu');
		expect(databaseInfo(join(root, 'al meu', 'backups', 'before-setup.db')).sets).toBe(0);
		expect(readFileSync(join(root, 'build', 'index.js'), 'utf8')).toBe('old');
		expect(existsSync(join(root, '.updating'))).toBe(false);
	});

	test('no copy, no setup', () => {
		openDatabase(join(root, 'data-local')).close();
		writeFileSync(join(root, 'data-local', 'backups'), 'a file, not a folder');
		const { status, output } = check();
		expect(status).toBe(1);
		expect(output).toContain('Nu am putut copia jurnalul');
	});
});
