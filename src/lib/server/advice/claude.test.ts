import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	fakeClaude,
	isRunning,
	type FakeAnswer,
	type FakeClaude
} from '../../../../tests/fake-claude.js';
import { askClaude, childEnv, claudeArgs, findClaude, readResult } from './claude.js';

describe('finding the program', () => {
	const node = (path: string) => ({ file: process.execPath, args: [path] });
	const program = (file: string) => ({ file, args: [] });
	const PACKAGE = String.raw`C:\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe`;
	const PROFILE = String.raw`C:\Users\x\.local\bin\claude.exe`;
	const STORE = String.raw`C:\Users\x\AppData\Local\Microsoft\WindowsApps`;
	const windows = { USERPROFILE: String.raw`C:\Users\x`, Path: String.raw`C:\x;C:\npm` };

	test.each<
		[string, NodeJS.Platform, string | undefined, Record<string, string>, string[], object | null]
	>([
		['a script', 'linux', '/c/fake.mjs', {}, ['/c/fake.mjs'], node('/c/fake.mjs')],
		['a script on Windows', 'win32', 'C:\\f.js', {}, ['C:\\f.js'], node('C:\\f.js')],
		['a program', 'linux', '/c/claude', {}, ['/c/claude'], program('/c/claude')],
		['a program on Windows', 'win32', 'C:\\c.exe', {}, ['C:\\c.exe'], program('C:\\c.exe')],
		['a wrong path, never another one', 'linux', '/c/x', { PATH: '/b' }, ['/b/claude'], null],
		['a .cmd', 'win32', 'C:\\npm\\c.cmd', windows, ['C:\\npm\\c.cmd', PACKAGE], null],
		['a .BAT', 'win32', 'C:\\c.BAT', windows, ['C:\\c.BAT', PACKAGE], null],
		['a .ps1', 'win32', 'C:\\c.ps1', windows, ['C:\\c.ps1', PACKAGE], null],
		['PATH', 'linux', undefined, { PATH: '/a:/b' }, ['/b/claude'], program('/b/claude')],
		[
			'the package of npm',
			'win32',
			undefined,
			windows,
			['C:\\npm\\claude.cmd', PACKAGE],
			program(PACKAGE)
		],
		['only a .cmd on Path', 'win32', undefined, windows, ['C:\\npm\\claude.cmd'], null],
		['the profile', 'win32', undefined, windows, [PROFILE], program(PROFILE)],
		[
			'Path before the profile',
			'win32',
			undefined,
			windows,
			[PROFILE, 'C:\\x\\claude.exe'],
			program('C:\\x\\claude.exe')
		],
		[
			'never the shortcuts of the Windows store',
			'win32',
			undefined,
			{ Path: `${STORE}\\;C:\\npm` },
			[`${STORE}\\claude.exe`, PACKAGE],
			program(PACKAGE)
		],
		['nothing', 'linux', undefined, { PATH: '/a:/b' }, [], null],
		['no PATH', 'linux', undefined, {}, ['claude', '/claude'], null],
		['no PATH on Windows', 'win32', undefined, {}, ['claude.exe', '\\claude.exe'], null]
	])('%s', (_, platform, claudePath, env, files, expected) => {
		const isFile = (path: string) => files.includes(path);
		expect(findClaude({ ...(claudePath ? { claudePath } : {}), platform, env, isFile })).toEqual(
			expected
		);
	});

	test('an empty part of PATH is not the current folder', () => {
		const asked: string[] = [];
		const isFile = (path: string) => asked.push(path) < 0;
		findClaude({ platform: 'linux', env: { PATH: ':/a::.:' }, isFile });
		findClaude({ platform: 'win32', env: { PATH: ';;C:\\a;' }, isFile });
		expect(asked.every((path) => path.startsWith('/a/') || path.startsWith('C:\\a\\'))).toBe(true);
		expect(asked.length).toBeGreaterThan(1);
	});
});

const FORBIDDEN = {
	ANTHROPIC_API_KEY: 'key',
	ANTHROPIC_AUTH_TOKEN: 'token',
	ANTHROPIC_BASE_URL: 'http://127.0.0.1:1',
	CLAUDE_CODE_USE_BEDROCK: '1',
	CLAUDE_CODE_USE_VERTEX: '1',
	CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR: '3',
	CLAUDE_CODE_CUSTOM_OAUTH_URL: 'http://127.0.0.1:1'
};

test('the environment of the child', () => {
	const kept = {
		PATH: '/a',
		HOME: '/home/x',
		USERPROFILE: 'C:\\Users\\x',
		HTTPS_PROXY: 'http://proxy',
		CLAUDE_CODE_OAUTH_TOKEN: 'own'
	};
	const dropped = {
		...FORBIDDEN,
		Anthropic_Api_Key: 'key',
		ANTHROPIC_CUSTOM_HEADERS: 'x',
		claude_code_use_foundry: '1',
		CLAUDECODE: '1',
		CLAUDE_CODE_SIMPLE: '1',
		NOTHING: undefined
	};
	expect(childEnv({ ...kept, ...dropped, CLAUDE_CODE_MAX_RETRIES: '9' })).toEqual({
		...kept,
		CLAUDE_CODE_MAX_RETRIES: '1',
		CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
	});
});

const schema = { type: 'object', additionalProperties: false };
const ARGS = [
	'-p',
	'--output-format',
	'json',
	'--json-schema',
	JSON.stringify(schema),
	'--tools',
	'',
	'--disable-slash-commands',
	'--strict-mcp-config',
	'--setting-sources',
	'',
	'--no-session-persistence',
	'--system-prompt',
	'Fii scurt.',
	'--model',
	'sonnet'
];

test('the arguments', () => {
	expect(claudeArgs('Fii scurt.', schema)).toEqual(ARGS);
});

test.each<[object, string]>([
	[{ is_error: true, api_error_status: 403 }, 'signed_out'],
	[{ is_error: true, result: 'Please run /login' }, 'signed_out'],
	[{ is_error: true, result: "You've hit your usage limit" }, 'limit'],
	[{ is_error: true, result: 'Overloaded' }, 'failed'],
	[{ is_error: true }, 'failed'],
	[{ is_error: false, structured_output: null }, 'invalid'],
	[[], 'invalid']
])('%j means %s', (answer, reason) => {
	expect(readResult(JSON.stringify(answer))).toEqual({ ok: false, reason });
});

describe('asking', () => {
	let fake: FakeClaude;
	let dataDir: string;
	beforeEach(() => {
		fake = fakeClaude();
		dataDir = realpathSync(mkdtempSync(join(tmpdir(), 'homegym-ask-')));
		for (const [name, value] of Object.entries({ ...fake.env, ...FORBIDDEN })) {
			vi.stubEnv(name, value);
		}
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(dataDir, { recursive: true, force: true });
		rmSync(fake.env.FAKE_CLAUDE_DIR, { recursive: true, force: true });
	});

	const ask = (
		answer: FakeAnswer,
		options: Partial<Parameters<typeof askClaude>[0]> = {}
	): ReturnType<typeof askClaude> => {
		fake.next(answer);
		const command = { file: process.execPath, args: [fake.env.CLAUDE_PATH] };
		return askClaude({
			command,
			system: 'Fii scurt.',
			schema,
			prompt: 'Ce fac azi?',
			dataDir,
			...options
		});
	};
	const allGone = () => fake.calls().every(({ pids }) => !pids.some(isRunning));

	test('an answer, with exactly what the program got', async () => {
		const prompt = 'ș'.repeat(100_000);
		const output = { verdict: 'Bun, așa.' };
		const result = await ask({ mode: 'answer', output }, { prompt });
		expect(result).toEqual({ ok: true, output, ms: expect.any(Number) as number });
		const [call] = fake.calls();
		expect(call.argv).toEqual(ARGS);
		expect(call.stdin === prompt).toBe(true);
		expect(realpathSync(call.cwd)).toBe(join(dataDir, 'claude'));
		expect(readdirSync(call.cwd)).toEqual([]);
		expect(Object.keys(call.env).filter((name) => name in FORBIDDEN)).toEqual([]);
		expect(call.env.CLAUDE_CODE_MAX_RETRIES).toBe('1');
	});

	test.each<[FakeAnswer['mode'], string]>([
		['signed_out', 'signed_out'],
		['refused', 'signed_out'],
		['limit', 'limit'],
		['offline', 'offline'],
		['text', 'invalid'],
		['garbage', 'invalid'],
		['retries', 'invalid'],
		['crash', 'failed']
	])('%s gives %s', async (mode, reason) => {
		expect(await ask({ mode })).toMatchObject({ ok: false, reason });
	});

	test('no program, or one that can not be started', async () => {
		const missing = { ok: false, reason: 'missing' };
		expect(await ask({ mode: 'text' }, { command: null })).toMatchObject(missing);
		const plain = join(dataDir, 'plain');
		writeFileSync(plain, 'not a program', { mode: 0o644 });
		for (const file of [plain, resolve('tests/no-claude.mjs')]) {
			expect(await ask({ mode: 'text' }, { command: { file, args: [] } })).toMatchObject(missing);
		}
	});

	test('too long: the program and its own child are gone', async () => {
		const from = performance.now();
		// Long enough for the fake to start its child.
		const result = await ask({ mode: 'hang' }, { timeoutMs: 1500 });
		expect(result).toMatchObject({ ok: false, reason: 'timeout' });
		expect(performance.now() - from).toBeLessThan(4000);
		expect(fake.calls()[0].pids).toHaveLength(2);
		expect(allGone()).toBe(true);
	});

	test('cancelled: the same', async () => {
		const stop = new AbortController();
		const asked = ask({ mode: 'hang' }, { signal: stop.signal });
		await expect.poll(() => fake.calls().length, { timeout: 5000 }).toBe(1);
		stop.abort();
		expect(await asked).toMatchObject({ ok: false, reason: 'cancelled' });
		expect(allGone()).toBe(true);
	});

	test('cancelled before it began: nothing starts', async () => {
		const result = await ask({ mode: 'text' }, { signal: AbortSignal.abort() });
		expect(result).toMatchObject({ ok: false, reason: 'cancelled' });
		expect(fake.calls()).toEqual([]);
	});

	test('a program that ends without reading a long question', async () => {
		const result = await ask({ mode: 'crash' }, { prompt: 'x'.repeat(5_000_000) });
		expect(result).toMatchObject({ ok: false, reason: 'failed' });
	});

	test('far too much text', async () => {
		const result = await ask({ mode: 'answer', output: 'x'.repeat(3_000_000) });
		expect(result).toMatchObject({ ok: false, reason: 'invalid' });
		expect(allGone()).toBe(true);
	});
});
