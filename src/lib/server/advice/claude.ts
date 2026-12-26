import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, posix, win32 } from 'node:path';

/** Starts the installed Claude Code, always on the plan's own sign-in, and stops it whole. */

export type ClaudeFailure =
	| 'missing'
	| 'signed_out'
	| 'limit'
	| 'day_limit'
	| 'offline'
	| 'timeout'
	| 'cancelled'
	| 'invalid'
	| 'failed';
export type ClaudeResult =
	{ ok: true; output: unknown; ms: number } | { ok: false; reason: ClaudeFailure; ms: number };
export type ClaudeCommand = { file: string; args: string[] };

type Answer = { ok: true; output: unknown } | { ok: false; reason: ClaudeFailure };
type Variables = Record<string, string | undefined>;

/** The most starts in a day, also of the test of the connection, so that nothing can use up the plan. */
export const DAY_LIMIT = 30;

export const FAILURE_TEXT: Record<Exclude<ClaudeFailure, 'cancelled'>, string> = {
	missing: 'Nu găsesc Claude Code pe calculatorul pe care rulează aplicația.',
	signed_out:
		'Claude nu e conectat pe calculatorul pe care rulează aplicația. Deschide Claude Code acolo și intră în cont.',
	limit: 'Ai atins limita planului tău Claude. Încearcă mai târziu.',
	day_limit: `Aplicația a întrebat Claude de ${DAY_LIMIT} de ori azi. Până mâine răspund regulile ei.`,
	offline: 'Aplicația nu ajunge la Claude. Verifică internetul de la calculatorul pe care rulează.',
	timeout: 'Claude nu a răspuns într-un minut.',
	invalid: 'Răspunsul lui Claude nu a putut fi folosit.',
	failed: 'Claude s-a oprit cu o eroare.'
};

const PACKAGE = ['node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'];

/** The file to start, without a shell; null when there is none. */
export function findClaude({
	claudePath,
	platform,
	env,
	isFile
}: {
	claudePath?: string;
	platform: NodeJS.Platform;
	env: Variables;
	isFile: (path: string) => boolean;
}): ClaudeCommand | null {
	const isWindows = platform === 'win32';
	const path = isWindows ? win32 : posix;
	// A wrong path never falls back: that could start a program nobody chose.
	if (claudePath) {
		const file = path.resolve(claudePath);
		if (/\.(cmd|bat|ps1)$/i.test(file) || !isFile(file)) return null;
		return /\.m?js$/i.test(file) ? { file: process.execPath, args: [file] } : { file, args: [] };
	}
	const variable = (name: string) =>
		isWindows ? Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1] : env[name];
	const folders = (variable('PATH') ?? '')
		.split(path.delimiter)
		.filter((folder) => path.isAbsolute(folder))
		// What the Windows store puts there are shortcuts, which don't start like a program.
		.filter((folder) => !isWindows || !/\\Microsoft\\WindowsApps(\\|$)/i.test(folder));
	const candidates = folders.flatMap((folder) =>
		isWindows
			? [path.join(folder, 'claude.exe'), path.join(folder, ...PACKAGE)]
			: [path.join(folder, 'claude')]
	);
	const profile = isWindows && variable('USERPROFILE');
	if (profile) candidates.push(path.join(profile, '.local', 'bin', 'claude.exe'));
	const file = candidates.find(isFile);
	return file ? { file, args: [] } : null;
}

const FORBIDDEN =
	/^(ANTHROPIC_.*|CLAUDE_CODE_USE_.*|CLAUDE_CODE_API_KEY_.*|CLAUDE_CODE_CUSTOM_OAUTH_URL|CLAUDECODE|CLAUDE_CODE_SIMPLE)$/i;

/** Without anything that could bring an API key or another address. */
export function childEnv(env: Variables): Record<string, string> {
	const kept = Object.entries(env).filter(
		(each): each is [string, string] => each[1] !== undefined && !FORBIDDEN.test(each[0])
	);
	return {
		...Object.fromEntries(kept),
		// More tries would hide a reached limit behind our own time limit.
		CLAUDE_CODE_MAX_RETRIES: '1',
		CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
	};
}

export function claudeArgs(system: string, schema: object): string[] {
	return [
		'-p',
		...['--output-format', 'json'],
		...['--json-schema', JSON.stringify(schema)],
		// No tool, server, skill or command: the answer is all that it can give.
		...['--tools', ''],
		'--disable-slash-commands',
		'--strict-mcp-config',
		...['--setting-sources', ''],
		'--no-session-persistence',
		...['--system-prompt', system],
		...['--model', 'sonnet']
	];
}

function parse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** What the program printed, as an answer or the reason why there is none. */
export function readResult(stdout: string): Answer {
	const printed = parse(stdout);
	const failure = (reason: ClaudeFailure): Answer => ({ ok: false, reason });
	if (typeof printed !== 'object' || printed === null) return failure('invalid');
	const { is_error, api_error, api_error_status, subtype, result, structured_output } =
		printed as Record<string, unknown>;
	if (is_error !== true) {
		return structured_output == null ? failure('invalid') : { ok: true, output: structured_output };
	}
	if (api_error === 'no_credential' || api_error_status === 401 || api_error_status === 403) {
		return failure('signed_out');
	}
	if (api_error_status === 429) return failure('limit');
	if (api_error === 'connection_failed') return failure('offline');
	if (typeof subtype === 'string' && subtype.includes('retries')) return failure('invalid');
	const text = typeof result === 'string' ? result : '';
	if (text.includes('/login')) return failure('signed_out');
	if (/limit/i.test(text)) return failure('limit');
	return failure('failed');
}

const isWindows = process.platform === 'win32';

/** The program with everything it has started. */
function killTree(child: ChildProcess): void {
	const { pid } = child;
	if (pid === undefined) return;
	if (isWindows) {
		const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
		spawn(taskkill, ['/pid', String(pid), '/T', '/F'], {
			windowsHide: true,
			stdio: 'ignore'
		}).on('error', () => child.kill('SIGKILL'));
		return;
	}
	try {
		process.kill(-pid, 'SIGKILL');
	} catch {
		// It has ended already.
	}
}

const TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 1_000_000;
/** How long a killed program may take to end. */
const KILL_MS = 2000;

/** One question. Always gives a result, by then the program has ended. */
export async function askClaude({
	command,
	system,
	schema,
	prompt,
	dataDir,
	signal,
	timeoutMs = TIMEOUT_MS
}: {
	command: ClaudeCommand | null;
	system: string;
	schema: object;
	prompt: string;
	dataDir: string;
	signal?: AbortSignal;
	timeoutMs?: number;
}): Promise<ClaudeResult> {
	const from = performance.now();
	const answer = await run();
	return { ...answer, ms: Math.round(performance.now() - from) };

	function run(): Promise<Answer> | Answer {
		if (signal?.aborted) return { ok: false, reason: 'cancelled' };
		if (!command) return { ok: false, reason: 'missing' };
		const cwd = join(dataDir, 'claude');
		let child: ChildProcess;
		try {
			mkdirSync(cwd, { recursive: true });
		} catch {
			return { ok: false, reason: 'failed' };
		}
		try {
			child = spawn(command.file, [...command.args, ...claudeArgs(system, schema)], {
				cwd,
				env: childEnv(process.env),
				windowsHide: true,
				// A group of its own, so that it can be killed whole.
				detached: !isWindows,
				stdio: ['pipe', 'pipe', 'ignore']
			});
		} catch {
			return { ok: false, reason: 'missing' };
		}
		return new Promise((resolve) => {
			const chunks: Buffer[] = [];
			let size = 0;
			let stopped: ClaudeFailure | undefined;
			let giveUp: NodeJS.Timeout | undefined;

			const finish = (answer: Answer) => {
				clearTimeout(limit);
				clearTimeout(giveUp);
				signal?.removeEventListener('abort', cancel);
				resolve(answer);
			};
			const stop = (reason: ClaudeFailure) => {
				if (stopped) return;
				stopped = reason;
				killTree(child);
				giveUp = setTimeout(() => finish({ ok: false, reason }), KILL_MS);
			};
			const cancel = () => stop('cancelled');
			const limit = setTimeout(() => stop('timeout'), timeoutMs);
			signal?.addEventListener('abort', cancel);

			child.stdout!.on('data', (chunk: Buffer) => {
				size += chunk.length;
				if (size > MAX_OUTPUT) stop('invalid');
				else chunks.push(chunk);
			});
			child.once('error', () => finish({ ok: false, reason: stopped ?? 'missing' }));
			child.once('close', (code) => {
				if (stopped) return finish({ ok: false, reason: stopped });
				const stdout = Buffer.concat(chunks).toString('utf8');
				const isBroken = code !== 0 && parse(stdout) === undefined;
				finish(isBroken ? { ok: false, reason: 'failed' } : readResult(stdout));
			});
			// One that ends before reading everything breaks the pipe; its result says why.
			child.stdin!.on('error', () => {});
			child.stdin!.end(prompt);
		});
	}
}
