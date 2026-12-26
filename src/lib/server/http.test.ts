import { gunzipSync } from 'node:zlib';
import { number, strictObject } from 'valibot';
import { describe, expect, test } from 'vitest';
import { apiError, checkHost, checkMutation, compress, readBody } from './http.js';

const HOST = 'laptop.example.ts.net';
const ORIGIN = `https://${HOST}`;
const JSON_TYPE = 'application/json';

function request(method: string, contentType?: string, origin?: string): Request {
	const headers = new Headers();
	if (contentType) headers.set('content-type', contentType);
	if (origin) headers.set('origin', origin);
	return new Request(`${ORIGIN}/api/health`, { method, headers });
}

describe('checkMutation', () => {
	test.each(['GET', 'HEAD', 'OPTIONS'])('lets %s pass without any header', (method) => {
		expect(checkMutation(request(method), HOST)).toBeNull();
	});

	test.each([
		['PATCH', `${JSON_TYPE}; charset=utf-8`, ORIGIN],
		['POST', JSON_TYPE, 'https://LAPTOP.Example.TS.net']
	])('allows %s with %s from %s', (method, type, origin) => {
		expect(checkMutation(request(method, type, origin), HOST)).toBeNull();
	});

	test.each([
		['PATCH', 'text/plain', ORIGIN],
		['PATCH', undefined, ORIGIN],
		['PATCH', JSON_TYPE, 'https://evil.example'],
		['PATCH', JSON_TYPE, 'null'],
		['PATCH', JSON_TYPE, undefined],
		['DELETE', JSON_TYPE, `${ORIGIN}:8443`]
	])('refuses %s with %s from %s', async (method, type, origin) => {
		const response = checkMutation(request(method, type, origin), HOST);
		expect(response?.status).toBe(403);
		expect(await response?.json()).toEqual({
			error: 'Cererea a fost refuzată: nu vine din aplicație.'
		});
	});
});

describe('checkHost', () => {
	test.each([
		['localhost', '127.0.0.1'],
		['127.0.0.1', '127.0.0.1'],
		['[::1]', '127.0.0.1'],
		[HOST, '127.0.0.1'],
		['192.0.2.5', '192.0.2.5'],
		['[fd7a::1]', 'fd7a::1'],
		['laptop', 'Laptop']
	])('%s passes with HOST=%s', (hostname, configured) => {
		expect(checkHost(hostname, configured)).toBeNull();
	});

	test.each(['evil.test', 'localhost.evil.test', 'ts.net', 'evilts.net', '192.0.2.5', ''])(
		'%j is refused',
		async (hostname) => {
			const response = checkHost(hostname, '127.0.0.1');
			expect(response?.status).toBe(403);
			expect(await response?.json()).toEqual({
				error: 'Cererea a fost refuzată: adresa nu e a aplicației.'
			});
		}
	);

	test('a name of ALLOWED_HOSTS passes, only whole', () => {
		const allowed = ['gym.example.com'];
		expect(checkHost('gym.example.com', '127.0.0.1')?.status).toBe(403);
		expect(checkHost('Gym.Example.com', '127.0.0.1', allowed)).toBeNull();
		for (const name of ['example.com', 'x.gym.example.com', 'gym.example.com.evil.test']) {
			expect(checkHost(name, '127.0.0.1', allowed)?.status).toBe(403);
		}
	});
});

test('apiError answers with the sentence as JSON', async () => {
	const response = apiError(409, 'Nu merge.');
	expect(response.status).toBe(409);
	expect(response.headers.get('content-type')).toContain('application/json');
	expect(await response.json()).toEqual({ error: 'Nu merge.' });
});

describe('readBody', () => {
	const schema = strictObject({ count: number() });
	const send = (body: string) =>
		readBody(new Request(`${ORIGIN}/api/x`, { method: 'PUT', body }), schema);

	test('gives the checked data', async () => {
		expect(await send('{ "count": 2 }')).toEqual({ data: { count: 2 } });
	});

	test.each(['', '{', 'null', '{}', '{ "count": "2" }', '{ "count": 2, "more": 1 }'])(
		'refuses %j',
		async (body) => {
			const result = await send(body);
			if (!('response' in result)) throw new Error('not refused');
			expect(result.response.status).toBe(400);
			expect(await result.response.json()).toEqual({ error: 'Datele trimise nu sunt corecte.' });
		}
	);
});

describe('compress', () => {
	const page = `<p>${'Împins culcat '.repeat(500)}</p>`;
	const answer = async (accepts: string, type: string, body = page, more = {}) => {
		const headers = { 'content-type': type, 'x-own': 'yes', ...more };
		const from = new Request(ORIGIN, { headers: { 'accept-encoding': accepts } });
		return compress(from, new Response(body, { status: 201, headers }));
	};

	test.each(['text/html', 'application/json; charset=utf-8'])('%s', async (type) => {
		const response = await answer('gzip, deflate, br', type);
		expect(response.status).toBe(201);
		expect(response.headers.get('content-encoding')).toBe('gzip');
		expect(response.headers.get('vary')).toBe('Accept-Encoding');
		expect(response.headers.get('x-own')).toBe('yes');
		const packed = Buffer.from(await response.arrayBuffer());
		expect(packed.length).toBeLessThan(1000);
		expect(gunzipSync(packed).toString()).toBe(page);
	});

	test.each([
		['a browser that can not', 'br', 'text/html', page, {}],
		['a video', 'gzip', 'video/mp4', page, {}],
		['the events', 'gzip', 'text/event-stream', page, {}],
		['a file to keep', 'gzip', JSON_TYPE, page, { 'content-disposition': 'attachment' }],
		['something small', 'gzip', JSON_TYPE, '{}', {}]
	])('not for %s', async (_, accepts, type, body, more) => {
		const response = await answer(accepts, type, body, more);
		expect(response.headers.get('content-encoding')).toBeNull();
		expect(await response.text()).toBe(body);
	});
});
