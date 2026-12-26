import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { freePort, portInUse, startServer, tempDir } from './helpers';

const REFUSAL = 'Cererea a fost refuzată: nu vine din aplicație.';
const migrationCount = readdirSync('src/lib/server/db/migrations').length;
const SECURITY_HEADERS = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'no-referrer',
	'x-frame-options': 'DENY',
	'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
};

function patchFrom(url: string, origin: string): Promise<Response> {
	return fetch(`${url}/api/health`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', origin },
		body: '{}'
	});
}

function database(dataDir: string, sql: string): unknown {
	const db = new DatabaseSync(join(dataDir, 'homegym.db'));
	try {
		return db.prepare(sql).all();
	} finally {
		db.close();
	}
}

function externalIPv4(): string[] {
	return Object.values(networkInterfaces())
		.flatMap((addresses) => addresses ?? [])
		.filter((address) => address.family === 'IPv4' && !address.internal)
		.map((address) => address.address);
}

test('listens only on this computer, even with HOST left empty', async () => {
	const server = await startServer({ env: { HOST: '' } });
	try {
		expect(server.output()).toContain('Listening on http://127.0.0.1:');
		expect((await fetch(server.url)).status).toBe(200);
		for (const address of externalIPv4()) {
			await expect(fetch(server.url.replace('127.0.0.1', address))).rejects.toThrow();
		}
	} finally {
		await server.stop();
	}
});

test('PORT left empty falls back to the default', async () => {
	test.skip(await portInUse(4321), 'the app is running on 4321');
	const server = await startServer({ env: { PORT: '' } });
	try {
		expect(server.output()).toContain('Listening on http://127.0.0.1:4321');
	} finally {
		await server.stop();
	}
});

test('.env and relative folders mean the project folder, not the current one', () => {
	// A copy of the start script with a stand-in server, to leave the real .env alone.
	const project = realpathSync(tempDir());
	mkdirSync(join(project, 'scripts'));
	mkdirSync(join(project, 'build'));
	for (const name of ['start.mjs', 'env.mjs', 'quiet-sqlite.mjs']) {
		copyFileSync(join('scripts', name), join(project, 'scripts', name));
	}
	writeFileSync(join(project, 'package.json'), '{ "type": "module" }');
	writeFileSync(join(project, '.env'), 'FROM_DOTENV=yes');
	writeFileSync(
		join(project, 'build', 'index.js'),
		`import { resolve } from 'node:path';
		console.log(JSON.stringify([process.env.FROM_DOTENV, resolve('data-local')]));`
	);
	const output = execFileSync(process.execPath, [join(project, 'scripts', 'start.mjs')], {
		cwd: tempDir(),
		encoding: 'utf8'
	});
	expect(JSON.parse(output)).toEqual(['yes', join(project, 'data-local')]);
});

test('health answers, with the security headers', async () => {
	const server = await startServer();
	try {
		const response = await fetch(`${server.url}/api/health`);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			ok: true,
			version: expect.any(String),
			schema: migrationCount
		});
		expect(Object.fromEntries(response.headers)).toMatchObject(SECURITY_HEADERS);
	} finally {
		await server.stop();
	}
});

test('/dev/ui is missing without DEV_UI', async () => {
	const server = await startServer();
	try {
		expect((await fetch(`${server.url}/dev/ui`)).status).toBe(404);
	} finally {
		await server.stop();
	}
});

test('a foreign origin gets 403', async () => {
	const server = await startServer();
	try {
		const response = await patchFrom(server.url, 'https://evil.example');
		expect(response.status).toBe(403);
		expect(await response.json()).toEqual({ error: REFUSAL });
		expect(Object.fromEntries(response.headers)).toMatchObject(SECURITY_HEADERS);
	} finally {
		await server.stop();
	}
});

test('another name for this computer gets 403, whatever it asks', async () => {
	const server = await startServer();
	/** `fetch` doesn't let a test choose the `Host`. */
	const ask = (method: string, path: string, host: string) =>
		new Promise<{ status?: number; body: string }>((done, failed) => {
			httpRequest(server.url + path, { method, headers: { host } }, (response) => {
				let body = '';
				response.on('data', (chunk: Buffer) => (body += chunk.toString()));
				response.on('end', () => done({ status: response.statusCode, body }));
			})
				.on('error', failed)
				.end();
		});
	try {
		for (const [method, path] of [
			['GET', '/'],
			['GET', '/api/state'],
			['GET', '/api/export/baza-de-date'],
			['OPTIONS', '/api/state'],
			['POST', '/api/backup']
		]) {
			const { status, body } = await ask(method, path, 'evil.test');
			expect([path, status]).toEqual([path, 403]);
			expect(JSON.parse(body)).toEqual({
				error: 'Cererea a fost refuzată: adresa nu e a aplicației.'
			});
		}
		for (const host of ['localhost', '[::1]:4321', 'laptop.example.ts.net']) {
			expect((await ask('GET', '/api/state', host)).status).toBe(200);
		}
	} finally {
		await server.stop();
	}
});

test("a form-like request from elsewhere gets our refusal, not SvelteKit's", async () => {
	const server = await startServer();
	try {
		const response = await fetch(`${server.url}/api/health`, {
			method: 'POST',
			headers: { 'content-type': 'text/plain', origin: 'https://evil.example' },
			body: '{}'
		});
		expect(response.status).toBe(403);
		expect(await response.json()).toEqual({ error: REFUSAL });
		expect(Object.fromEntries(response.headers)).toMatchObject(SECURITY_HEADERS);
	} finally {
		await server.stop();
	}
});

test('starts without warnings', async () => {
	const server = await startServer();
	await server.stop();
	expect(server.output()).not.toContain('Warning');
});

test('the right origin passes the guard', async () => {
	const server = await startServer();
	try {
		// The guard lets it through; the route then has no PATCH.
		expect((await patchFrom(server.url, server.url)).status).toBe(405);
	} finally {
		await server.stop();
	}
});

test('data survives a restart', async () => {
	const first = await startServer();
	await first.stop();
	database(first.dataDir, `INSERT INTO settings VALUES ('a', '1')`);
	const second = await startServer({ dataDir: first.dataDir });
	try {
		expect((await fetch(`${second.url}/api/health`)).status).toBe(200);
	} finally {
		await second.stop();
	}
	expect(database(first.dataDir, 'SELECT key, value FROM settings')).toEqual([
		{ key: 'a', value: '1' }
	]);
	// Only the one of the day: nothing was migrated.
	const backups = readdirSync(join(first.dataDir, 'backups'));
	expect(backups.every((name) => name.startsWith('homegym-'))).toBe(true);
});

test('a newer database stops the start', async () => {
	const first = await startServer();
	await first.stop();
	database(first.dataDir, 'PRAGMA user_version = 99');
	await expect(startServer({ dataDir: first.dataDir })).rejects.toThrow('versiune mai nouă');
});

test('stops within 5 s while a page is connected', async () => {
	const server = await startServer();
	try {
		const response = await fetch(`${server.url}/api/events`);
		const reader = (response.body as ReadableStream<Uint8Array>).getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toBe(': ok\n\n');
		const { code, ms } = await server.stop('SIGINT');
		expect(code).toBe(0);
		expect(ms).toBeLessThan(5000);
		await reader.cancel().catch(() => {});
	} finally {
		await server.stop();
	}
});

test.describe('behind a proxy', () => {
	const HOST = 'laptop.example.ts.net';

	/** Like `tailscale serve`: the visitor's `Host` stays, and three headers are added. */
	async function proxyTo(url: string, host = HOST) {
		const proxy = createServer((incoming, outgoing) => {
			const passed = httpRequest(
				url + incoming.url,
				{
					method: incoming.method,
					headers: {
						'x-forwarded-host': host,
						...incoming.headers,
						host,
						'x-forwarded-proto': 'https',
						'x-forwarded-for': '198.51.100.2'
					}
				},
				(response) => {
					outgoing.writeHead(response.statusCode!, response.headers);
					outgoing.flushHeaders();
					response.pipe(outgoing);
				}
			);
			passed.on('error', () => outgoing.destroy());
			outgoing.on('close', () => passed.destroy());
			incoming.pipe(passed);
		});
		const port = await freePort();
		await new Promise<void>((done) => proxy.listen(port, '127.0.0.1', done));
		return {
			url: `http://127.0.0.1:${port}`,
			close: () => {
				proxy.closeAllConnections();
				proxy.close();
			}
		};
	}

	const writeSet = async (url: string, origin: string, more: Record<string, string> = {}) => {
		const at = Date.now();
		return fetch(`${url}/api/entries/${randomUUID()}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json', origin, ...more },
			body: JSON.stringify({
				at,
				exerciseId: 'dip',
				exerciseName: 'Bench dip',
				logType: 'reps',
				load: 'none',
				barCounted: true,
				startedAt: at,
				createdAt: at
			})
		});
	};

	test('pages, writes and events pass; a foreign page does not', async () => {
		const server = await startServer();
		const proxy = await proxyTo(server.url);
		try {
			const page = await fetch(proxy.url);
			expect(page.status).toBe(200);
			expect(await page.text()).toContain('HomeGym');

			const events = await fetch(`${proxy.url}/api/events`);
			const reader = (events.body as ReadableStream<Uint8Array>).getReader();
			const read = async () => new TextDecoder().decode((await reader.read()).value);
			expect(await read()).toBe(': ok\n\n');
			const from = Date.now();
			expect((await writeSet(proxy.url, `https://${HOST}`)).status).toBe(200);
			expect(await read()).toContain('event: changed');
			expect(Date.now() - from).toBeLessThan(1000);
			await reader.cancel();

			const evil = 'https://evil.example';
			expect((await writeSet(proxy.url, evil)).status).toBe(403);
			const forged = { 'x-forwarded-host': 'evil.example' };
			expect((await writeSet(proxy.url, evil, forged)).status).toBe(403);

			const local = server.url.replace('127.0.0.1', 'localhost');
			expect((await writeSet(local, local)).status).toBe(200);
		} finally {
			proxy.close();
			await server.stop();
		}
	});

	test('a name of its own passes only when it is in ALLOWED_HOSTS', async () => {
		const own = 'gym.example.com';
		const server = await startServer({ env: { ALLOWED_HOSTS: own } });
		const proxy = await proxyTo(server.url, own);
		const other = await proxyTo(server.url, 'other.example.com');
		try {
			expect((await fetch(proxy.url)).status).toBe(200);
			expect((await writeSet(proxy.url, `https://${own}`)).status).toBe(200);
			expect((await writeSet(proxy.url, 'https://example.com')).status).toBe(403);
			expect((await writeSet(proxy.url, `https://${HOST}`)).status).toBe(403);
			expect((await fetch(other.url)).status).toBe(403);
		} finally {
			proxy.close();
			other.close();
			await server.stop();
		}

		const plain = await startServer();
		const refused = await proxyTo(plain.url, own);
		try {
			expect((await fetch(refused.url)).status).toBe(403);
		} finally {
			refused.close();
			await plain.stop();
		}
	});
});
