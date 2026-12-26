import { mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export type FakeAnswer = {
	mode:
		| 'answer'
		| 'text'
		| 'garbage'
		| 'crash'
		| 'signed_out'
		| 'refused'
		| 'limit'
		| 'offline'
		| 'retries'
		| 'hang';
	output?: unknown;
	delayMs?: number;
};

export type Call = {
	argv: string[];
	stdin: string;
	env: Record<string, string>;
	cwd: string;
	/** Of the program, then of the child it started. */
	pids: number[];
};

/** A folder of its own for the fake program; `env` is for whoever starts it. */
export function fakeClaude() {
	const dir = mkdtempSync(join(tmpdir(), 'homegym-claude-'));
	return {
		env: { CLAUDE_PATH: resolve('tests/fake-claude.mjs'), FAKE_CLAUDE_DIR: dir },
		/** How it answers from now on. */
		next(answer: FakeAnswer): void {
			const file = join(dir, 'next.json');
			writeFileSync(`${file}.tmp`, JSON.stringify(answer));
			renameSync(`${file}.tmp`, file);
		},
		/** What it was given, in order. */
		calls(): Call[] {
			const count = readdirSync(dir).filter((name) => /^call-\d+\.json$/.test(name)).length;
			return Array.from(
				{ length: count },
				(_, index) => JSON.parse(readFileSync(join(dir, `call-${index + 1}.json`), 'utf8')) as Call
			);
		}
	};
}
export type FakeClaude = ReturnType<typeof fakeClaude>;

/** A killed process that nobody has asked about yet (state Z) counts as ended. */
export function isRunning(pid: number): boolean {
	try {
		process.kill(pid, 0);
	} catch {
		return false;
	}
	if (process.platform !== 'linux') return true;
	try {
		const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
		return stat.slice(stat.lastIndexOf(')') + 2)[0] !== 'Z';
	} catch {
		return false;
	}
}
