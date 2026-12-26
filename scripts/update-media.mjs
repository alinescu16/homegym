import { createHash } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { fail, isCommand, loadEnv, typedPath } from './env.mjs';
import { gitIn, repositoryOf } from './update.mjs';
import { flush, renameWithRetry } from './files.mjs';

/**
 * Puts new and changed pictures and videos of the exercises in MEDIA_DIR, from a zip or a folder
 * with `media.sha256`, or from the branch `media` of the repository. The other files there stay as
 * they are.
 *
 * @typedef {Map<string, () => Buffer>} Files What it holds, by path with `/`.
 * @typedef {{ added: string[]; replaced: string[]; same: string[]; refused: string[] }} Result
 */

const LIST = 'media.sha256';
/** The names that the app serves, and which frame each picture is. */
const NAME = /^(?:[a-z0-9]+(?:(?:-s)?\.mp4|\.jpg)|posters\.json)$/;
const MAX_FILE = 100 * 1024 * 1024;

/** The files of a zip, unpacked only when asked for. @param {Buffer} zip @returns {Files} */
export function readZip(zip) {
	const broken = new Error('Arhiva nu poate fi citită: nu este un zip întreg.');
	try {
		// The end record is last, before a comment of at most 64 KB.
		const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
		if (end < 0) throw broken;
		/** @type {Files} */
		const files = new Map();
		let at = zip.readUInt32LE(end + 16);
		for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
			if (zip.readUInt32LE(at) !== 0x02014b50) throw broken;
			const method = zip.readUInt16LE(at + 10);
			const packed = zip.readUInt32LE(at + 20);
			const nameLength = zip.readUInt16LE(at + 28);
			const start = zip.readUInt32LE(at + 42);
			const name = zip.toString('utf8', at + 46, at + 46 + nameLength).replaceAll('\\', '/');
			at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
			if (name.endsWith('/')) continue;
			files.set(name, () => {
				const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
				const data = zip.subarray(from, from + packed);
				if (method === 0) return data;
				if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_FILE });
				throw new Error('compresie necunoscută');
			});
		}
		return files;
	} catch {
		throw broken;
	}
}

/** The files of a folder and of the folders directly in it. @param {string} dir @returns {Files} */
function readFolder(dir) {
	/** @type {Files} */
	const files = new Map();
	for (const one of readdirSync(dir, { withFileTypes: true })) {
		const names = one.isDirectory()
			? readdirSync(join(dir, one.name), { withFileTypes: true })
					.filter((inner) => inner.isFile())
					.map((inner) => `${one.name}/${inner.name}`)
			: one.isFile()
				? [one.name]
				: [];
		for (const name of names) files.set(name, () => readFileSync(join(dir, name)));
	}
	return files;
}

/** @param {Buffer} data */
const hashOf = (data) => createHash('sha256').update(data).digest('hex');
/** @param {string} path */
const lastPart = (path) => path.slice(path.lastIndexOf('/') + 1);

/** The hashes of the list, by name. @param {string} text */
function readList(text) {
	/** @type {Map<string, string>} */
	const hashes = new Map();
	for (const line of text.split(/\r?\n/)) {
		const [, hash, path] = /^([0-9a-f]{64}) [ *](.+)$/i.exec(line.trim()) ?? [];
		if (hash) hashes.set(lastPart(path), hash.toLowerCase());
	}
	return hashes;
}

/**
 * @param {string} from A zip or a folder.
 * @param {string} dir MEDIA_DIR; made when it is missing.
 * @param {boolean} [isWhole] Then one file that can't be used is enough to change nothing.
 * @returns {Result}
 */
export function updateMedia(from, dir, isWhole = false) {
	if (!existsSync(from)) throw new Error(`Nu găsesc ${from}.`);
	const files = statSync(from).isDirectory() ? readFolder(from) : readZip(readFileSync(from));
	const list = [...files].find(([path]) => lastPart(path) === LIST);
	if (!list) throw new Error(`Lipsește ${LIST}, lista cu care verific fișierele.`);
	const hashes = readList(list[1]().toString('utf8'));
	mkdirSync(dir, { recursive: true });

	/** Those that are good, looked at before the first one is put. @type {[string, () => Buffer][]} */
	const good = [];
	/** @type {Result} */
	const result = { added: [], replaced: [], same: [], refused: [] };
	const found = new Set();
	for (const [path, read] of files) {
		const name = lastPart(path);
		if (!/\.(mp4|jpg)$|^posters\.json$/i.test(name)) continue;
		/** @param {string} why */
		const refuse = (why) => result.refused.push(`${path} (${why})`);
		const twice = found.has(name);
		found.add(name);
		if (!NAME.test(name)) refuse('nume nepotrivit');
		else if (twice) refuse('apare de două ori');
		else if (!hashes.has(name)) refuse(`nu e în ${LIST}`);
		else {
			try {
				if (hashOf(read()) !== hashes.get(name)) refuse('conținut stricat');
				else good.push([name, read]);
			} catch (error) {
				refuse(error instanceof Error ? error.message : 'nu poate fi citit');
			}
		}
	}
	for (const name of hashes.keys()) {
		if (!found.has(name)) result.refused.push(`${name} (e în listă, dar lipsește)`);
	}
	if (isWhole && result.refused.length) return result;
	for (const [name, read] of good) result[put(join(dir, name), read())].push(name);
	return result;
}

/** @param {string} path @param {Buffer} data @returns {'added' | 'replaced' | 'same'} */
function put(path, data) {
	const old = existsSync(path) ? statSync(path) : null;
	if (old?.size === data.length && readFileSync(path).equals(data)) return 'same';
	// Beside it, under a name the app doesn't serve: the app sees the old file or the whole new one.
	const partial = `${path}.nou`;
	try {
		writeFileSync(partial, data);
		// The address has the time of the file in it: a new one, whatever the clock says.
		if (old && statSync(partial).mtimeMs < old.mtimeMs + 1000) {
			const later = new Date(old.mtimeMs + 1000);
			utimesSync(partial, later, later);
		}
		flush(partial);
		renameWithRetry(partial, path);
	} finally {
		rmSync(partial, { force: true });
	}
	return old ? 'replaced' : 'added';
}

/** In MEDIA_DIR: the commit whose files are there, so that they aren't brought twice. */
const VERSION = '.version';

/**
 * The files of the newest commit of the branch `media`, which has `media/`, `media.sha256` and
 * `CREDITS.md`. It has no history, so only that commit is fetched, into a folder that goes away.
 * @param {string} url
 * @param {string} dir MEDIA_DIR
 * @returns {Result | null} Null when they are here already.
 */
export function fetchMedia(url, dir) {
	const AWAY = `Nu pot lua videoclipurile de la ${url}. Nu am schimbat nimic.`;
	mkdirSync(dir, { recursive: true });
	const at = gitIn(dir).need(AWAY, 'ls-remote', '--exit-code', url, 'refs/heads/media');
	const version = at.split(/\s/)[0];
	const mark = join(dir, VERSION);
	if (existsSync(mark) && readFileSync(mark, 'utf8').trim() === version) return null;
	const folder = mkdtempSync(join(tmpdir(), 'homegym-media-'));
	try {
		const { need } = gitIn(folder);
		need(AWAY, 'init', '--quiet');
		need(AWAY, 'config', 'core.autocrlf', 'false');
		need(AWAY, 'fetch', '--quiet', '--no-tags', '--depth=1', url, 'refs/heads/media');
		need(AWAY, 'checkout', '--quiet', '--detach', 'FETCH_HEAD');
		const result = updateMedia(folder, dir, true);
		if (!result.refused.length) writeFileSync(mark, `${need(AWAY, 'rev-parse', 'HEAD')}\n`);
		return result;
	} finally {
		rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
	}
}

/** Many names say nothing: then only how many. @param {string[]} files */
const named = (files) =>
	files.length > 10 ? `: ${files.length}.` : ` (${files.length}): ${files.join(', ')}`;

function main() {
	const from = process.argv[2];
	const path = from && typedPath(from);
	const { root } = loadEnv();
	const dir = process.env.MEDIA_DIR?.trim();
	if (!dir)
		throw new Error('Scrie întâi în .env folderul cu poze și videoclipuri: MEDIA_DIR=media');

	const result = path
		? updateMedia(path, resolve(dir))
		: fetchMedia(repositoryOf(root), resolve(dir));
	if (!result) {
		console.log('Nimic nou.');
		return;
	}
	const { added, replaced, same, refused } = result;
	if (added.length) console.log(`Noi${named(added)}`);
	if (replaced.length) console.log(`Înlocuite${named(replaced)}`);
	if (same.length) console.log(`Neschimbate: ${same.length}.`);
	if (refused.length) {
		console.error(`Refuzate (${refused.length}): ${refused.join(', ')}`);
		if (!path) console.error('Nu am schimbat nimic.');
		process.exitCode = 1;
	}
	if (added.length || replaced.length) console.log('Se văd în aplicație la următoarea deschidere.');
	else if (!refused.length) console.log('Nimic nou.');
}

if (isCommand(import.meta.url)) {
	try {
		main();
	} catch (error) {
		fail(error);
	}
}
