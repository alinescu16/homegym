import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fail, isCommand, typedPath } from './env.mjs';

/**
 * Looks through everything that a push would make public: the commits, who made them, the names
 * and the content of the files, also of those that a later commit removes.
 *   npm run check-push                 the branch `main` as it is here
 *   npm run check-push -- <branch>     another one, or a folder with its own repository
 *   npm run check-push -- --install    from now on Git runs it before each push
 */

/** The private words, one on a line, in the folder of the user: never in the repository. */
const WORDS = '.homegym-private-words';
const BRANCHES = ['main', 'media'];
const HOOK = '--hook';

/** What gives somebody away, whoever it is. @type {[string, RegExp][]} */
const PATTERNS = [
	[
		'adresă de e-mail',
		/(?<![\w.+-])(?!noreply@)[\w.+-]+@(?!(?:[\w-]+\.)*(?:example\.\w+|noreply\.github\.com)\b)[\w-]+(?:\.[\w-]+)*\.(?:com|ro|net|org|dev|io|eu|me)\b/gi
	],
	['adresă Tailscale', /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/g],
	['adresă din rețeaua de acasă', /\b(?:192\.168|10\.\d{1,3})\.\d{1,3}\.\d{1,3}\b/g],
	['nume Tailscale', /\b[\w-]+\.(?!example\.)[\w-]+\.ts\.net\b/gi],
	['folder de utilizator', /\b[A-Z]:[\\/]{1,2}Users[\\/]{1,2}(?!x\b|Public\b)[\w.-]+/gi],
	['folder de utilizator', /(?<![\w.])\/(?:home|Users)\/(?!x\b)[a-z][\w.-]*/g],
	['legătură spre o sesiune', /claude\.ai\/(?:code|chat|share|project|artifact)\/[\w/-]+/gi],
	[
		'cheie',
		/-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:gh[pousr]_|github_pat_|sk-ant-|sk-proj-|xox[bap]-|tskey-|AKIA[0-9A-Z]{12}|AIza)[\w-]{8,}/g
	]
];
/** Those that never belong there, whatever is in them. */
const REFUSED =
	/(?:^|\/)(?:docs|data-local|backups|\.superpowers|\.claude|test-results)\/|(?:^|\/)\.env(?!\.example$)[^/]*$|\.(?:db(?:-\w+)?|sqlite|bundle|zip|7z|rar|gz|log|pem|key|pfx|p12)$/i;

/** @param {string} root @param {string[]} words @param {string} [input] */
function git(root, words, input) {
	const { status, stdout, stderr, error } = spawnSync('git', words, {
		cwd: root,
		input,
		maxBuffer: 2 ** 31 - 1,
		windowsHide: true
	});
	if (error || status !== 0)
		throw new Error(`git ${words[0]}: ${error?.message ?? String(stderr)}`);
	return stdout;
}

/** The lines of the list; one between slashes is a regular expression. @param {string} text */
export function readWords(text) {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'))
		.map((line) => {
			const [, own] = /^\/(.+)\/$/.exec(line) ?? [];
			return new RegExp(own ?? line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
		});
}

/**
 * The parts of a picture that can say where, when or with what it was made.
 * @param {Buffer} data
 * @returns {string[]}
 */
export function metadataOf(data) {
	const found = [];
	if (data.readUInt32BE(0) === 0x89504e47) {
		for (let at = 8; at + 8 <= data.length; at += 12 + data.readUInt32BE(at)) {
			const kind = data.toString('latin1', at + 4, at + 8);
			if (/^(?:tEXt|zTXt|iTXt|eXIf|tIME)$/.test(kind)) found.push(`PNG ${kind}`);
		}
	} else if (data.readUInt16BE(0) === 0xffd8) {
		for (
			let at = 2;
			at + 4 <= data.length && data[at] === 0xff;
			at += 2 + data.readUInt16BE(at + 2)
		) {
			const kind = data[at + 1];
			if (kind === 0xda) break;
			// 0xE1 is Exif or XMP, 0xED Photoshop.
			if (kind === 0xe1 || kind === 0xed) found.push(`JPEG APP${kind - 0xe0}`);
		}
	} else if (data.toString('latin1', 4, 8) === 'ftyp') {
		const text = data.toString('latin1');
		for (const kind of ['\xa9xyz', '\xa9ART', '\xa9day', '\xa9cmt', '\xa9nam', 'loci', 'XMP_'])
			if (text.includes(kind)) found.push(`MP4 ${kind.replace('\xa9', '')}`);
	}
	return found;
}

/** @param {Buffer} data @param {RegExp[]} words @returns {string[]} */
function look(data, words) {
	// In packed data short words turn up by chance: only what reads as text counts there.
	const texts = data.includes(0)
		? [
				...(data.toString('latin1').match(/[\x20-\x7e\xa0-\xff]{6,}/g) ?? []),
				// How Windows programs write text in their files.
				...(data.toString('utf16le').match(/[\x20-\x7e]{6,}/g) ?? [])
			]
		: [data.toString('utf8')];
	const found = [];
	for (const text of texts) {
		for (const word of words) for (const [one] of text.matchAll(word)) found.push(`„${one}”`);
		for (const [what, pattern] of PATTERNS)
			for (const [one] of text.matchAll(pattern)) found.push(`${what}: ${one}`);
	}
	return [...new Set(found)];
}

/**
 * Everything wrong with these commits, in sentences.
 * @param {string} root
 * @param {string[]} range For `git rev-list`.
 * @param {RegExp[]} words
 * @returns {{ problems: string[]; commits: number; files: string[] }}
 */
export function checkCommits(root, range, words) {
	/** @type {string[]} */
	const problems = [];
	const list = (/** @type {string[]} */ ...more) =>
		git(root, ['rev-list', ...more, ...range, '--'])
			.toString('utf8')
			.split('\n')
			.filter(Boolean);
	const commits = list();
	for (const commit of commits) {
		// As it is stored: with the tree, the authors and the message.
		const text = git(root, ['cat-file', 'commit', commit]);
		for (const one of look(text, words)) problems.push(`commit ${commit.slice(0, 7)}: ${one}`);
	}
	/** @type {Map<string, Set<string>>} */
	const paths = new Map();
	/** @type {Set<string>} */
	const files = new Set();
	for (const commit of commits) {
		const tree = git(root, ['ls-tree', '-r', '-z', '--full-tree', commit]).toString('utf8');
		for (const line of tree.split('\0').filter(Boolean)) {
			const [, kind, id, path] = /^\d+ (\w+) ([0-9a-f]+)\t(.+)$/s.exec(line) ?? [];
			files.add(path);
			if (kind !== 'blob') problems.push(`${path}: e ${kind}, nu un fișier`);
			else paths.set(id, (paths.get(id) ?? new Set()).add(path));
		}
	}
	for (const path of files) {
		if (REFUSED.test(path)) problems.push(`${path}: nu are ce căuta aici`);
		for (const one of look(Buffer.from(path), words)) problems.push(`numele ${path}: ${one}`);
	}
	if (paths.size) {
		const all = git(root, ['cat-file', '--batch'], [...paths.keys()].join('\n') + '\n');
		let at = 0;
		for (const [id, names] of paths) {
			const end = all.indexOf(10, at);
			const size = Number(all.toString('latin1', at, end).split(' ')[2]);
			const data = all.subarray(end + 1, end + 1 + size);
			at = end + 2 + size;
			const name = [...names].join(', ');
			for (const one of look(data, words)) problems.push(`${name} (${id.slice(0, 7)}): ${one}`);
			if (size > 8)
				for (const one of metadataOf(data)) problems.push(`${name}: date ascunse, ${one}`);
		}
	}
	return { problems, commits: commits.length, files: [...files].sort() };
}

/**
 * What a push may not do at all, from the lines that Git gives to its hook.
 * @param {string} input
 * @returns {{ refused: string[]; ranges: string[][] }}
 */
export function readPush(input) {
	const refused = [];
	const ranges = [];
	for (const line of input.split('\n').filter(Boolean)) {
		const [, local, remote] = line.split(' ');
		const branch = remote.replace(/^refs\/heads\//, '');
		if (!BRANCHES.includes(branch) || branch === remote) {
			refused.push(`${remote}: se trimit doar ramurile ${BRANCHES.join(' și ')}`);
		} else if (/^0+$/.test(local)) refused.push(`${remote}: nu se șterge`);
		// All of it, not only what is new: the list of words may be newer than the last push.
		else ranges.push([local]);
	}
	return { refused, ranges };
}

/** A known scanner, when this computer has it. @param {string} root @param {string[]} range */
function gitleaks(root, range) {
	const { error, status, stdout, stderr } = spawnSync(
		'gitleaks',
		['git', '--no-banner', '--redact', `--log-opts=${range.join(' ')}`, '.'],
		{ cwd: root, encoding: 'utf8', windowsHide: true }
	);
	if (error) return null;
	return status === 0 ? [] : [`gitleaks: ${stdout}${stderr}`];
}

/** @param {string} root */
function install(root) {
	const folder = git(root, ['rev-parse', '--git-common-dir']).toString('utf8').trim();
	const file = join(resolve(root, folder), 'hooks', 'pre-push');
	const text = [
		'#!/bin/sh',
		'# Made by npm run check-push -- --install. Where the script is missing nothing is pushed.',
		`exec node "$(git rev-parse --show-toplevel)/scripts/check-push.mjs" ${HOOK}`,
		''
	].join('\n');
	if (existsSync(file) && readFileSync(file, 'utf8') !== text)
		throw new Error(`Există deja ${file}. Nu l-am schimbat.`);
	writeFileSync(file, text, { mode: 0o755 });
	console.log('De acum Git verifică singur înainte de fiecare trimitere.');
}

function main() {
	const given = process.argv[2];
	const isFolder = given !== undefined && given !== HOOK && existsSync(typedPath(given));
	const top = git(isFolder ? typedPath(given) : process.cwd(), ['rev-parse', '--show-toplevel']);
	const root = top.toString('utf8').trim();
	if (given === '--install') return install(root);

	const { refused, ranges } =
		given === HOOK
			? readPush(readFileSync(0, 'utf8'))
			: { refused: [], ranges: [[isFolder ? 'HEAD' : (given ?? 'main')]] };
	const list = join(homedir(), WORDS);
	if (!existsSync(list)) {
		throw new Error(
			`Scrie întâi în ~/${WORDS} cuvintele care nu au voie să apară, câte unul pe rând: numele tău, ale calculatoarelor, domeniul.`
		);
	}
	const words = readWords(readFileSync(list, 'utf8'));
	if (!words.length) throw new Error(`~/${WORDS} e gol.`);

	const problems = [...refused];
	for (const range of ranges) {
		const found = checkCommits(root, range, words);
		problems.push(...found.problems);
		const leaks = gitleaks(root, range);
		problems.push(...(leaks ?? []));
		console.error(
			`${found.commits} commit-uri, ${found.files.length} fișiere, ${words.length} cuvinte${leaks ? ', și cu gitleaks' : ''}.`
		);
	}
	if (problems.length) {
		throw new Error(`Nu e bun de trimis:\n${problems.map((one) => `- ${one}`).join('\n')}`);
	}
	console.error('Nimic privat.');
}

if (isCommand(import.meta.url)) {
	try {
		main();
	} catch (error) {
		fail(error);
	}
}
