import { createReadStream, readdirSync, readFileSync, statSync, type Stats } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import posters from '../../../data/posters.json';
import type { Media } from '../domain/media.js';
import { apiError } from './http.js';

const FILE = /^([a-z0-9]+)(?:(?:-s)?\.mp4|\.jpg)$/;

const version = (file: Stats) => Math.trunc(file.mtimeMs);

function findFile(path: string): Stats | null {
	try {
		const found = statSync(path);
		return found.isFile() ? found : null;
	} catch {
		return null;
	}
}

/** The address of a file of the folder; null when it isn't there. */
function addressOf(dir: string, name: string): string | null {
	const file = findFile(join(dir, name));
	return file && `/media/${name}?v=${version(file)}`;
}

const FRAMES_PER_S = 30;
/** Which frame of its video each picture is; the file of the folder wins over ours. */
const POSTERS = 'posters.json';
let read: { path: string; version: number; frames: Record<string, unknown> } | undefined;

function framesOf(dir: string): Record<string, unknown> {
	const path = join(dir, POSTERS);
	const file = findFile(path);
	if (!file) return posters;
	if (read?.path !== path || read.version !== version(file)) {
		let own = {};
		try {
			own = JSON.parse(readFileSync(path, 'utf8')) as object;
		} catch {
			// Ours stay.
		}
		read = { path, version: version(file), frames: { ...posters, ...own } };
	}
	return read.frames;
}

/** The address of a video, which starts where its picture stands: then nothing jumps between them. */
function videoAddress(dir: string, id: string, name: string): string | null {
	const address = addressOf(dir, name);
	const frame = framesOf(dir)[id];
	if (!address || typeof frame !== 'number' || !(frame > 0)) return address;
	return `${address}#t=${((frame + 0.5) / FRAMES_PER_S).toFixed(3)}`;
}

/** The same exercises, those that have a picture with its address and that of the small video. */
export function withMedia<T extends { id: string }>(
	exercises: T[],
	dir: string | undefined
): (T & { image?: string; video?: string })[] {
	if (!dir) return exercises;
	// Once for the whole list, instead of looking for files that aren't there.
	const names = namesIn(dir);
	return exercises.map((exercise) => {
		const { id } = exercise;
		const image = names.has(`${id}.jpg`) && addressOf(dir, `${id}.jpg`);
		if (!image) return exercise;
		const small = `${id}-s.mp4`;
		const video = names.has(small) && videoAddress(dir, id, small);
		return { ...exercise, image, ...(video ? { video } : {}) };
	});
}

function namesIn(dir: string): Set<string> {
	try {
		return new Set(readdirSync(dir));
	} catch {
		return new Set();
	}
}

/** What the folder holds for an exercise; null when there is nothing. */
export function mediaFor(id: string, dir: string | undefined): Media | null {
	if (!dir) return null;
	const media = {
		video: videoAddress(dir, id, `${id}.mp4`),
		smallVideo: videoAddress(dir, id, `${id}-s.mp4`),
		image: addressOf(dir, `${id}.jpg`)
	};
	return media.video || media.smallVideo || media.image ? media : null;
}

/** Answers GET and HEAD for one file of an exercise that `isKnown`. */
// eslint-disable-next-line @typescript-eslint/require-await -- the contract is a promise
export async function serveMedia(
	request: Request,
	dir: string | undefined,
	file: string,
	isKnown: (id: string) => boolean
): Promise<Response> {
	const id = FILE.exec(file)?.[1];
	const path = dir && id && isKnown(id) ? join(dir, file) : null;
	const found = path && findFile(path);
	if (!path || !found) return apiError(404, 'Fișierul nu există.');

	const { size } = found;
	const etag = `"${size}-${version(found)}"`;
	const ownVersion = new URL(request.url).searchParams.get('v') === String(version(found));
	const headers = new Headers({
		'accept-ranges': 'bytes',
		'cache-control': ownVersion ? 'private, max-age=31536000, immutable' : 'private, no-cache',
		etag
	});
	if (request.headers.get('if-none-match') === etag) {
		return new Response(null, { status: 304, headers });
	}

	const ifRange = request.headers.get('if-range');
	const range = !ifRange || ifRange === etag ? readRange(request.headers.get('range'), size) : null;
	if (range === 'outside') {
		headers.set('content-range', `bytes */${size}`);
		return new Response(null, { status: 416, headers });
	}
	headers.set('content-type', file.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg');
	headers.set('content-length', String(range ? range.end - range.start + 1 : size));
	if (range) headers.set('content-range', `bytes ${range.start}-${range.end}/${size}`);
	const body =
		request.method === 'HEAD'
			? null
			: // Node's own stream type, the same thing at run time.
				(Readable.toWeb(createReadStream(path, range ?? {})) as unknown as ReadableStream);
	return new Response(body, { status: range ? 206 : 200, headers });
}

/** Null for no range, several, or one that makes no sense: the whole file then. */
function readRange(
	header: string | null,
	size: number
): { start: number; end: number } | 'outside' | null {
	const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
	if (!from && !to) return null;
	if (!from) {
		const last = Number(to);
		return last && size ? { start: Math.max(0, size - last), end: size - 1 } : 'outside';
	}
	const start = Number(from);
	if (to && Number(to) < start) return null;
	if (start >= size) return 'outside';
	return { start, end: to ? Math.min(Number(to), size - 1) : size - 1 };
}
