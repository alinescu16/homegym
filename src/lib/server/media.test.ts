import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { mediaFor, serveMedia, withMedia } from './media.js';

const BYTES = Uint8Array.from({ length: 1000 }, (_, index) => index % 251);
let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'homegym-media-'));
	writeFileSync(join(dir, 'squat.mp4'), BYTES);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const known = (id: string) => id === 'squat' || id === 'plank';
type Options = {
	headers?: Record<string, string>;
	method?: string;
	query?: string;
	/** `null`: MEDIA_DIR isn't set. */
	folder?: string | null;
};

function get(file = 'squat.mp4', options: Options = {}) {
	const { headers = {}, method = 'GET', query = '', folder = dir } = options;
	const url = `http://localhost/media/${encodeURIComponent(file)}${query}`;
	return serveMedia(new Request(url, { method, headers }), folder ?? undefined, file, known);
}
const body = async (response: Response) => new Uint8Array(await response.arrayBuffer());

test('the whole file', async () => {
	const response = await get();
	expect(response.status).toBe(200);
	expect(Object.fromEntries(response.headers)).toMatchObject({
		'content-length': '1000',
		'accept-ranges': 'bytes',
		'content-type': 'video/mp4'
	});
	expect(await body(response)).toEqual(BYTES);
});

test.each([
	['bytes=0-9', 0, 9],
	['bytes=990-', 990, 999],
	['bytes=-5', 995, 999],
	['bytes=-5000', 0, 999],
	['bytes=990-5000', 990, 999]
])('%s', async (range, first, last) => {
	const response = await get('squat.mp4', { headers: { range } });
	expect(response.status).toBe(206);
	expect(response.headers.get('content-range')).toBe(`bytes ${first}-${last}/1000`);
	expect(response.headers.get('content-length')).toBe(String(last - first + 1));
	expect(await body(response)).toEqual(BYTES.slice(first, last + 1));
});

test.each(['bytes=1000-', 'bytes=-0'])('%s is out of the file', async (range) => {
	const response = await get('squat.mp4', { headers: { range } });
	expect(response.status).toBe(416);
	expect(response.headers.get('content-range')).toBe('bytes */1000');
});

test.each(['bytes=0-1,5-6', 'items=0-1', 'bytes=9-0', 'bytes=-'])(
	'%s is ignored',
	async (range) => {
		const response = await get('squat.mp4', { headers: { range } });
		expect(response.status).toBe(200);
		expect(await body(response)).toEqual(BYTES);
	}
);

test('a copy the browser has is not sent again', async () => {
	const etag = (await get()).headers.get('etag')!;
	const response = await get('squat.mp4', { headers: { 'if-none-match': etag } });
	expect(response.status).toBe(304);
	expect(await body(response)).toHaveLength(0);
});

test('a range of an older file gives the whole new one', async () => {
	const headers = { range: 'bytes=0-9', 'if-range': '"old"' };
	expect((await get('squat.mp4', { headers })).status).toBe(200);
	const etag = (await get()).headers.get('etag')!;
	expect((await get('squat.mp4', { headers: { ...headers, 'if-range': etag } })).status).toBe(206);
});

test('HEAD has the headers alone', async () => {
	const response = await get('squat.mp4', { method: 'HEAD' });
	expect(response.status).toBe(200);
	expect([...response.headers]).toEqual([...(await get()).headers]);
	expect(await body(response)).toHaveLength(0);
});

test('kept for good only under its own version', async () => {
	const v = Math.trunc(statSync(join(dir, 'squat.mp4')).mtimeMs);
	const cache = async (query: string) =>
		(await get('squat.mp4', { query })).headers.get('cache-control');
	expect(await cache(`?v=${v}`)).toBe('private, max-age=31536000, immutable');
	expect(await cache(`?v=${v - 1}`)).toBe('private, no-cache');
	expect(await cache('')).toBe('private, no-cache');
});

test.each([
	'../squat.mp4',
	'..\\squat.mp4',
	'squat.MP4',
	'squat.txt',
	'con.mp4',
	'squat-s-s.mp4',
	'plank.mp4',
	'squat.jpg'
])('%s is not found', async (file) => {
	writeFileSync(join(dir, 'squat.txt'), 'x');
	writeFileSync(join(dir, 'con.mp4'), 'x');
	mkdirSync(join(dir, 'squat.jpg'));
	expect((await get(file)).status).toBe(404);
});

test('nothing without a folder', async () => {
	expect((await get('squat.mp4', { folder: null })).status).toBe(404);
	expect((await get('squat.mp4', { folder: join(dir, 'gone') })).status).toBe(404);
	expect(mediaFor('squat', undefined)).toBeNull();
	expect(mediaFor('squat', join(dir, 'gone'))).toBeNull();
});

test('the addresses of what an exercise has', () => {
	expect(mediaFor('plank', dir)).toBeNull();
	writeFileSync(join(dir, 'plank.jpg'), 'x');
	const address = (file: string) =>
		`/media/${file}?v=${Math.trunc(statSync(join(dir, file)).mtimeMs)}`;
	expect(mediaFor('plank', dir)).toEqual({
		video: null,
		smallVideo: null,
		image: address('plank.jpg')
	});
	writeFileSync(join(dir, 'squat-s.mp4'), 'x');
	expect(mediaFor('squat', dir)).toEqual({
		video: `${address('squat.mp4')}#t=2.683`,
		smallVideo: `${address('squat-s.mp4')}#t=2.683`,
		image: null
	});
});

test('a list has the pictures, with the small videos beside them', () => {
	const all = ['squat', 'plank', 'walk', 'dip'].map((id) => ({ id }));
	for (const name of ['squat.jpg', 'squat-s.mp4', 'plank.jpg', 'walk-s.mp4']) {
		writeFileSync(join(dir, name), BYTES);
	}
	mkdirSync(join(dir, 'dip.jpg'));
	const at = (name: string) => `/media/${name}?v=${Math.trunc(statSync(join(dir, name)).mtimeMs)}`;
	expect(withMedia(all, dir)).toEqual([
		{ id: 'squat', image: at('squat.jpg'), video: `${at('squat-s.mp4')}#t=2.683` },
		{ id: 'plank', image: at('plank.jpg') },
		{ id: 'walk' },
		{ id: 'dip' }
	]);
	expect(withMedia(all, join(dir, 'missing'))).toEqual(all);
	expect(withMedia(all, undefined)).toEqual(all);
});

test('a video starts at the frame of its picture; the file of the folder wins', () => {
	const start = () => mediaFor('squat', dir)!.video!.split('#')[1];
	expect(start()).toBe('t=2.683');
	const write = (text: string, second: number) => {
		writeFileSync(join(dir, 'posters.json'), text);
		utimesSync(join(dir, 'posters.json'), second, second);
	};
	write('{"squat": 15, "plank": 3}', 1);
	expect(start()).toBe('t=0.517');
	write('{"squat": 0}', 2);
	expect(start()).toBeUndefined();
	write('{"squat": "15"}', 3);
	expect(start()).toBeUndefined();
	write('{"plank": 3}', 4);
	expect(start()).toBe('t=2.683');
	for (const [i, text] of ['no json', 'null', '7', '[]'].entries()) {
		write(text, 5 + i);
		expect(start()).toBe('t=2.683');
	}
});
