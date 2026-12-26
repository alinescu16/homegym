// Stands in for Claude Code in the tests. `next.json` in FAKE_CLAUDE_DIR says how it answers;
// each start leaves a `call-<n>.json` there, with what it was given.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_CLAUDE_DIR ?? '';
/** @typedef {import('./fake-claude.ts').FakeAnswer} FakeAnswer */
/** @type {unknown} */
const read = JSON.parse(readFileSync(join(dir, 'next.json'), 'utf8'));
const { mode, output, delayMs = 0 } = /** @type {FakeAnswer} */ (read);

if (mode === 'crash') {
	process.stderr.write('Something broke.\n');
	process.exit(3);
}

/** @type {Buffer[]} */
const chunks = [];
process.stdin.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
await once(process.stdin, 'end');

/** @type {(number | undefined)[]} */
const pids = [process.pid];
if (mode === 'hang') {
	const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
	pids.push(child.pid);
}

const count = readdirSync(dir).filter((name) => /^call-\d+\.json$/.test(name)).length;
const file = join(dir, `call-${count + 1}.json`);
if (existsSync(file)) throw new Error(`${file} is there already`);
const call = {
	argv: process.argv.slice(2),
	stdin: Buffer.concat(chunks).toString('utf8'),
	env: process.env,
	cwd: process.cwd(),
	pids
};
writeFileSync(`${file}.tmp`, JSON.stringify(call));
renameSync(`${file}.tmp`, file);

if (mode === 'hang') await new Promise(() => setInterval(() => {}, 1000));
await new Promise((done) => setTimeout(done, delayMs));

/** @param {object} fields */
const failure = (fields) => ({ type: 'result', subtype: 'success', is_error: true, ...fields });
const success = { type: 'result', subtype: 'success', is_error: false };
/** @type {Record<Exclude<typeof mode, 'garbage'>, { is_error: boolean } & Record<string, unknown>>} */
const ANSWERS = {
	answer: { ...success, structured_output: output },
	hang: success,
	text: { ...success, result: 'Sigur, iată ce cred.' },
	signed_out: failure({
		api_error: 'no_credential',
		api_error_status: null,
		result: 'Not logged in · Please run /login'
	}),
	refused: failure({
		api_error: null,
		api_error_status: 401,
		result: 'Failed to authenticate. API Error: 401'
	}),
	limit: failure({
		api_error: null,
		api_error_status: 429,
		result: 'API Error: Request rejected (429)'
	}),
	offline: failure({
		api_error: 'connection_failed',
		api_error_status: null,
		result: 'API Error: Connection refused'
	}),
	retries: { ...failure({}), subtype: 'error_max_structured_output_retries' }
};
const text = mode === 'garbage' ? '{ "type": "result", "structu' : JSON.stringify(ANSWERS[mode]);
process.exitCode = mode === 'garbage' || !ANSWERS[mode].is_error ? 0 : 1;
process.stdout.write(text);
