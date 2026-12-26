import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { checkCommits, metadataOf, readPush, readWords } from './check-push.mjs';

let root: string;
const git = (...words: string[]) =>
	execFileSync('git', words, {
		cwd: root,
		encoding: 'utf8',
		env: {
			...process.env,
			GIT_CONFIG_GLOBAL: '/dev/null',
			GIT_AUTHOR_NAME: 'x',
			GIT_AUTHOR_EMAIL: 'x@example.com',
			GIT_COMMITTER_NAME: 'x',
			GIT_COMMITTER_EMAIL: 'x@users.noreply.github.com'
		}
	}).trim();
function commit(files: Record<string, string | Buffer>, message = 'more', ...more: string[]) {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), content);
	}
	git('add', '-A', '-f');
	git('commit', '-q', '--allow-empty', '-m', message, ...more);
}
const words = readWords('# mine\n\nmaria\r\n/\\bgym\\.home\\b/\n');
const problems = () => checkCommits(root, ['HEAD'], words).problems;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'homegym-check-'));
	git('init', '-q', '-b', 'main');
	commit({
		'README.md': 'https://laptop.example.ts.net C:\\Users\\x\\gym /home/x a@example.com 127.0.0.1',
		'.env.example': 'PORT='
	});
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test('what is meant for everyone passes', () => {
	commit({}, 'With a helper\n\nCo-Authored-By: Claude <noreply@anthropic.com>');
	expect(checkCommits(root, ['HEAD'], words)).toEqual({
		problems: [],
		commits: 2,
		files: ['.env.example', 'README.md']
	});
});

test.each<[string, Record<string, string | Buffer>, string]>([
	['a word, whatever its case', { 'a.txt': 'of MARIA' }, 'a.txt'],
	['a pattern of the list', { 'a.txt': 'https://gym.home/' }, 'gym.home'],
	['a word in a name', { 'maria/a.txt': '' }, 'numele maria/a.txt'],
	['a word in a binary', { 'a.mp4': Buffer.from('\0\0\0\x01by maria k\0\xff', 'latin1') }, 'maria'],
	['the same as Windows writes it', { 'a.bin': Buffer.from('by maria k', 'utf16le') }, 'maria'],
	['an address', { 'a.txt': `ion@${'posta'}.ro` }, 'adresă de e-mail'],
	['a tailnet', { 'a.txt': `pc.tail1234.${'ts'}.net` }, 'nume Tailscale'],
	['an address in it', { 'a.txt': `${100}.101.2.3` }, 'adresă Tailscale'],
	['a home folder', { 'a.txt': `C:\\${'Users'}\\Ion\\gym` }, 'folder de utilizator'],
	['one of Linux', { 'a.txt': `cd /${'home'}/ion/gym` }, 'folder de utilizator'],
	['a session', { 'a.txt': `https://claude.${'ai'}/code/session_1` }, 'legătură spre o sesiune'],
	['a key', { 'a.txt': `${'ghp'}_0123456789abcdef` }, 'cheie'],
	['a file that never goes', { 'docs/spec.md': 'x' }, 'nu are ce căuta aici'],
	['settings', { '.env': 'PORT=1' }, 'nu are ce căuta aici'],
	['a database', { 'x/homegym.db-wal': 'x' }, 'nu are ce căuta aici']
])('refused: %s', (_, files, sentence) => {
	commit(files);
	expect(problems().join('\n')).toContain(sentence);
	// Taken out later, it is still in what goes out.
	for (const path of Object.keys(files)) git('rm', '-q', path);
	commit({});
	expect(problems().join('\n')).toContain(sentence);
});

test('refused: in the message, and who made it', () => {
	commit({}, 'as Maria asked');
	expect(problems().join()).toContain('maria'.replace('m', 'M'));
	git(
		'commit',
		'-q',
		'--amend',
		'--allow-empty',
		'-m',
		'ok',
		'--author',
		`Ion <ion@${'posta'}.ro>`
	);
	expect(problems().join()).toContain('adresă de e-mail: ion@');
});

test('hidden data of pictures', () => {
	const chunk = (kind: string) =>
		Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from(kind), Buffer.alloc(5)]);
	const png = (...kinds: string[]) =>
		Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), ...kinds.map(chunk)]);
	expect(metadataOf(png('IHDR', 'IDAT', 'IEND'))).toEqual([]);
	expect(metadataOf(png('IHDR', 'tEXt', 'IEND'))).toEqual(['PNG tEXt']);
	expect(metadataOf(Buffer.from('ffd8ffe000040000ffda0000', 'hex'))).toEqual([]);
	expect(metadataOf(Buffer.from('ffd8ffe100040000ffda0000', 'hex'))).toEqual(['JPEG APP1']);
	const mp4 = (text: string) => Buffer.from(`\0\0\0\x18ftypisom${text}`, 'latin1');
	expect(metadataOf(mp4('\xa9too'))).toEqual([]);
	expect(metadataOf(mp4('\xa9xyz'))).toEqual(['MP4 xyz']);
	for (const name of ['squat.jpg', 'squat.mp4', 'squat-s.mp4'])
		expect(metadataOf(readFileSync(join('tests/e2e/media', name)))).toEqual([]);
});

test('only two branches go out, and none is deleted', () => {
	const [one, none] = ['1'.repeat(40), '0'.repeat(40)];
	const push = (local: string, remote: string) =>
		readPush(`refs/heads/x ${local} ${remote} ${none}\n`);
	expect(push(one, 'refs/heads/main')).toEqual({ refused: [], ranges: [[one]] });
	expect(push(one, 'refs/heads/media').refused).toEqual([]);
	for (const other of ['refs/heads/build-v1', 'refs/tags/main', 'refs/heads/main/x'])
		expect(push(one, other)).toMatchObject({
			refused: [expect.stringContaining(other)],
			ranges: []
		});
	expect(push(none, 'refs/heads/main').refused).toHaveLength(1);
});
