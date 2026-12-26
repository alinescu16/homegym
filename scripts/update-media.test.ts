import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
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
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mediaFor } from '#lib/server/media.js';
import { fetchMedia, updateMedia } from './update-media.mjs';

let root: string;
let media: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'homegym-update-media-'));
	media = join(root, 'media');
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const listOf = (files: Record<string, string>) =>
	Object.entries(files)
		.map(([name, text]) => `${hash(text)}  ${name}\r\n`)
		.join('');

function folder(files: Record<string, string>, list = listOf(files)): string {
	const dir = join(root, 'new');
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(join(dir, 'media'), { recursive: true });
	for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'media', name), text);
	writeFileSync(join(dir, 'media.sha256'), list);
	return dir;
}

/** A zip as the usual programs write it, every other file packed. */
function zip(files: Record<string, string>): string {
	const parts: Buffer[] = [];
	const entries: Buffer[] = [];
	let at = 0;
	Object.entries(files).forEach(([name, text], i) => {
		const packed = i % 2 ? Buffer.from(text) : deflateRawSync(text);
		const path = Buffer.from(name);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(path.length, 26);
		const entry = Buffer.alloc(46);
		entry.writeUInt32LE(0x02014b50, 0);
		entry.writeUInt16LE(i % 2 ? 0 : 8, 10);
		entry.writeUInt32LE(packed.length, 20);
		entry.writeUInt32LE(text.length, 24);
		entry.writeUInt16LE(path.length, 28);
		entry.writeUInt32LE(at, 42);
		entries.push(entry, path);
		parts.push(local, path, packed);
		at += 30 + path.length + packed.length;
	});
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length / 2, 10);
	end.writeUInt32LE(at, 16);
	const file = join(root, 'new.zip');
	writeFileSync(file, Buffer.concat([...parts, ...entries, end]));
	return file;
}

describe('update-media', () => {
	test('adds, replaces and leaves what is the same and what is not in the archive', () => {
		updateMedia(folder({ 'squat.jpg': 'a', 'squat.mp4': 'b', 'bench.jpg': 'c' }), media);
		const files = { 'squat.jpg': 'a', 'squat.mp4': 'new', 'squat-s.mp4': 'd' };
		expect(updateMedia(folder(files), media)).toEqual({
			added: ['squat-s.mp4'],
			replaced: ['squat.mp4'],
			same: ['squat.jpg'],
			refused: []
		});
		expect(readFileSync(join(media, 'squat.mp4'), 'utf8')).toBe('new');
		expect(readdirSync(media).sort()).toEqual([
			'bench.jpg',
			'squat-s.mp4',
			'squat.jpg',
			'squat.mp4'
		]);
	});

	test('takes the frames of the pictures, beside the list or with the files', () => {
		const frames = '{"squat": 80}';
		const dir = folder(
			{ 'squat.jpg': 'one' },
			listOf({ 'squat.jpg': 'one', 'posters.json': frames })
		);
		writeFileSync(join(dir, 'posters.json'), frames);
		expect(updateMedia(dir, media, true)).toMatchObject({ added: ['squat.jpg', 'posters.json'] });
		const changed = folder({ 'posters.json': '{}' });
		expect(updateMedia(changed, media, true)).toMatchObject({ replaced: ['posters.json'] });
		expect(readFileSync(join(media, 'posters.json'), 'utf8')).toBe('{}');
	});

	test('reads a zip, whatever folder the files are in', () => {
		const files = { 'squat.jpg': 'picture '.repeat(50), 'squat.mp4': 'video' };
		const from = zip({
			'x/media.sha256': listOf(files),
			'x/media/squat.jpg': files['squat.jpg'],
			'x/media/squat.mp4': files['squat.mp4'],
			'x/exercitii.patch': 'not media'
		});
		expect(updateMedia(from, media)).toMatchObject({
			added: ['squat.jpg', 'squat.mp4'],
			refused: []
		});
		expect(readFileSync(join(media, 'squat.jpg'), 'utf8')).toBe(files['squat.jpg']);
	});

	test('refuses other names, other content and what the list misses, and does the rest', () => {
		const list = listOf({ 'ok.jpg': 'a', 'bad.jpg': 'other', 'Big.jpg': 'c', 'gone.mp4': 'd' });
		const from = folder({ 'ok.jpg': 'a', 'bad.jpg': 'b', 'Big.jpg': 'c', 'extra.jpg': 'e' }, list);
		const { added, refused } = updateMedia(from, media);
		expect(added).toEqual(['ok.jpg']);
		expect(refused.toSorted()).toEqual([
			'gone.mp4 (e în listă, dar lipsește)',
			'media/Big.jpg (nume nepotrivit)',
			'media/bad.jpg (conținut stricat)',
			'media/extra.jpg (nu e în media.sha256)'
		]);
		expect(readdirSync(media)).toEqual(['ok.jpg']);
	});

	test('a path that leads out of the folder writes only by its name', () => {
		const from = zip({ 'media.sha256': listOf({ 'squat.jpg': 'a' }), '../../squat.jpg': 'a' });
		expect(updateMedia(from, media).added).toEqual(['squat.jpg']);
		expect(readdirSync(root).sort()).toEqual(['media', 'new.zip']);
	});

	test('the address changes, also over a file with a later time', () => {
		updateMedia(folder({ 'squat.jpg': 'a' }), media);
		const later = new Date(Date.now() + 86_400_000);
		utimesSync(join(media, 'squat.jpg'), later, later);
		const before = mediaFor('squat', media)?.image;
		const from = folder({ 'squat.jpg': 'b' });
		utimesSync(join(from, 'media', 'squat.jpg'), new Date(0), new Date(0));
		updateMedia(from, media);
		expect(mediaFor('squat', media)?.image).not.toBe(before);
		expect(statSync(join(media, 'squat.jpg')).mtimeMs).toBeGreaterThan(later.getTime());
	});

	test('without a list, or with a broken archive, nothing is written', () => {
		expect(() => updateMedia(zip({ 'squat.jpg': 'a' }), media)).toThrow('Lipsește media.sha256');
		writeFileSync(join(root, 'cut.zip'), 'PK');
		expect(() => updateMedia(join(root, 'cut.zip'), media)).toThrow('nu este un zip întreg');
		expect(() => updateMedia(join(root, 'none.zip'), media)).toThrow('Nu găsesc');
		expect(readdirSync(root)).not.toContain('media');
	});

	test('as a command it takes the folder from MEDIA_DIR and says what it did', () => {
		const run = (from: string) =>
			execFileSync(process.execPath, [resolve('scripts/update-media.mjs'), from], {
				env: { ...process.env, INIT_CWD: '', MEDIA_DIR: media },
				encoding: 'utf8'
			});
		const from = folder({ 'squat.jpg': 'a' });
		expect(run(from)).toContain('Noi (1): squat.jpg');
		expect(run(from)).toContain('Neschimbate: 1.');
		const many = Array.from({ length: 11 }, (_, i) => [`e${i}.jpg`, `${i}`] as const);
		const output = run(folder(Object.fromEntries(many)));
		expect(output).toContain('Noi: 11.');
		expect(output).not.toContain('e1.jpg');
	});
});

describe('from the branch of the repository', () => {
	const git = (cwd: string, ...words: string[]) =>
		execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...words], {
			cwd,
			encoding: 'utf8'
		});
	/** The branch as it is published: one commit, each time a new one. */
	function publish(files: Record<string, string>, list?: string): string {
		const dir = folder(files, list);
		writeFileSync(join(dir, 'CREDITS.md'), 'credit');
		git(dir, 'init', '-q', '-b', 'media');
		git(dir, 'config', 'core.autocrlf', 'false');
		git(dir, 'add', '.');
		git(dir, 'commit', '-qm', 'media');
		return dir;
	}

	test('all of it at first, then what changed, then nothing', () => {
		const url = publish({ 'squat.mp4': 'one', 'squat.jpg': 'still' });
		expect(fetchMedia(url, media)).toMatchObject({ added: ['squat.jpg', 'squat.mp4'] });
		expect(fetchMedia(url, media)).toBeNull();
		publish({ 'squat.mp4': 'two', 'squat.jpg': 'still' });
		expect(fetchMedia(url, media)).toEqual({
			added: [],
			replaced: ['squat.mp4'],
			same: ['squat.jpg'],
			refused: []
		});
		expect(readFileSync(join(media, 'squat.mp4'), 'utf8')).toBe('two');
		expect(readdirSync(media).sort()).toEqual(['.version', 'squat.jpg', 'squat.mp4']);
	}, 30_000);

	test('one bad file is enough to change nothing', () => {
		const url = publish({ 'squat.mp4': 'one' });
		fetchMedia(url, media);
		const files = { 'curl.mp4': 'new', 'squat.mp4': 'two' };
		publish(files, listOf({ ...files, 'squat.mp4': 'other' }));
		const result = fetchMedia(url, media);
		expect(result?.refused).toEqual(['media/squat.mp4 (conținut stricat)']);
		expect(result?.added).toEqual([]);
		expect(readFileSync(join(media, 'squat.mp4'), 'utf8')).toBe('one');
		publish(files);
		expect(fetchMedia(url, media)).toMatchObject({ added: ['curl.mp4'], replaced: ['squat.mp4'] });
	}, 30_000);

	test('a repository that can not be reached is said', () => {
		expect(() => fetchMedia(join(root, 'nowhere'), media)).toThrow('Nu pot lua videoclipurile');
	});
});
