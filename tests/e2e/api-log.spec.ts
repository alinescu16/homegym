import { randomUUID } from 'node:crypto';
import { expect, test } from './fixtures';
import { patch, seedEntry, type Server } from './helpers';

test.skip(({ viewport }) => viewport!.width >= 768, 'nothing here depends on the screen');

const MIN = 60_000;
const REFUSED = { error: 'Datele trimise nu sunt corecte.' };

const newEntry = (at: number) => ({
	exerciseId: 'pushup',
	exerciseName: 'Push-up',
	logType: 'reps',
	load: 'none',
	barCounted: true,
	startedAt: at,
	createdAt: at,
	at
});
const newSet = (entryId: string, at: number) => ({ entryId, startedAt: at, createdAt: at, at });
const without = (body: object, field: string) =>
	Object.fromEntries(Object.entries(body).filter(([name]) => name !== field));

const get = async (server: Server, path: string) => {
	const response = await fetch(server.url + path);
	return { status: response.status, body: (await response.json()) as unknown, response };
};

test('a new entry and a new set are stored and answered whole', async ({ server }) => {
	const at = Date.now() - MIN;
	const [entryId, setId] = [randomUUID(), randomUUID()];
	const entry = await patch(server.url, `/api/entries/${entryId}`, newEntry(at));
	expect(entry.status).toBe(200);
	const record = (await entry.json()) as Record<string, unknown>;
	expect(record).toMatchObject({
		id: entryId,
		exerciseId: 'pushup',
		logType: 'reps',
		day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
		startedAt: at,
		finishedAt: null,
		barCounted: true,
		note: '',
		updatedAt: at,
		deletedAt: null
	});
	const set = await patch(server.url, `/api/sets/${setId}`, newSet(entryId, at));
	expect(set.status).toBe(200);
	const stored = {
		id: setId,
		entryId,
		startedAt: at,
		stoppedAt: null,
		durationMs: null,
		reps: null,
		toFailure: false,
		weightG: null,
		pace: null,
		createdAt: at,
		updatedAt: at,
		deletedAt: null
	};
	expect(await set.json()).toEqual(stored);

	const state = await get(server, '/api/state');
	expect(state.response.headers.get('cache-control')).toBe('no-store');
	expect(state.body).toMatchObject({
		tz: 'Europe/Bucharest',
		restSound: true,
		open: { ...record, sets: [stored] },
		exercises: {
			goblet: { restS: 90, long: false, main: expect.arrayContaining(['quads']) }
		}
	});
	const { serverNow } = state.body as { serverNow: number };
	expect(Math.abs(serverNow - Date.now())).toBeLessThan(5000);

	const page = await get(server, `/api/log/${entryId}`);
	expect(page.response.headers.get('cache-control')).toBe('no-store');
	expect(page.body).toMatchObject({
		entry: { id: entryId, sets: [stored] },
		exercise: { id: 'pushup', steps: expect.any(Array) },
		last: null,
		weights: [],
		barCounted: true
	});
});

test('what is refused, and what is not', async ({ server }) => {
	const at = Date.now() - MIN;
	const entryId = randomUUID();
	const entry = `/api/entries/${entryId}`;
	await patch(server.url, entry, newEntry(at));
	const setId = randomUUID();
	const set = `/api/sets/${setId}`;
	await patch(server.url, set, newSet(entryId, at));

	const status = async (path: string, body: object) => {
		const response = await patch(server.url, path, body);
		const answer = (await response.json()) as object;
		if (response.status === 400) expect(answer, JSON.stringify(body)).toEqual(REFUSED);
		return response.status;
	};
	const ahead = (minutes: number) => Date.now() + minutes * MIN;
	const fresh = () => `/api/sets/${randomUUID()}`;
	const clocked = newSet(entryId, at);
	const cases: [string, object, number][] = [
		['/api/entries/1', newEntry(at), 400],
		['/api/sets/1', clocked, 400],
		[set, { reps: 5, colour: 'red', at }, 400],
		[entry, { day: '2026-01-01', at }, 400],
		[set, { reps: 5 }, 400],
		...[
			'exerciseId',
			'exerciseName',
			'logType',
			'load',
			'startedAt',
			'createdAt',
			'barCounted'
		].map((field): [string, object, number] => [
			`/api/entries/${randomUUID()}`,
			without(newEntry(at), field),
			400
		]),
		[fresh(), without(clocked, 'entryId'), 400],
		[fresh(), without(clocked, 'createdAt'), 400],
		...[0, 101, 1.5, '8'].map((reps): [string, object, number] => [set, { reps, at }, 400]),
		...[-1, 500_001].map((weightG): [string, object, number] => [set, { weightG, at }, 400]),
		[set, { durationMs: 43_200_001, at }, 400],
		...[1, 100, null].map((reps): [string, object, number] => [set, { reps, at }, 200]),
		...[0, 500_000].map((weightG): [string, object, number] => [set, { weightG, at }, 200]),
		[set, { durationMs: 43_200_000, at }, 200],
		[set, { toFailure: true, at }, 200],
		[set, { toFailure: true, reps: 12, at }, 200],
		[set, { stoppedAt: at - 1, at }, 400],
		[fresh(), { entryId, createdAt: at, stoppedAt: at, at }, 400],
		[set, { stoppedAt: ahead(4), at }, 200],
		[set, { stoppedAt: null, at }, 400],
		[entry, { finishedAt: ahead(4), at }, 200],
		[entry, { finishedAt: null, at }, 400],
		[entry, { note: 'ș'.repeat(500), at }, 200],
		[entry, { note: 'ș'.repeat(501), at }, 400]
	];
	for (const [path, body, expected] of cases) {
		expect(await status(path, body), `${path} ${JSON.stringify(body).slice(0, 200)}`).toBe(
			expected
		);
	}
	const broken = await fetch(server.url + set, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', origin: server.url },
		body: '{ "reps": '
	});
	expect(broken.status).toBe(400);

	const { body } = await get(server, `/api/log/${entryId}`);
	expect(body).toMatchObject({
		entry: {
			finishedAt: expect.any(Number),
			sets: [{ id: setId, stoppedAt: expect.any(Number), reps: 12, weightG: 500_000 }]
		}
	});
});

test('a time more than 5 minutes ahead is told to wait', async ({ server }) => {
	const at = Date.now() - MIN;
	const later = Date.now() + 6 * MIN;
	const [entryId, setId] = [randomUUID(), randomUUID()];
	const entry = `/api/entries/${entryId}`;
	const set = `/api/sets/${setId}`;
	await patch(server.url, entry, newEntry(at));
	await patch(server.url, set, newSet(entryId, at));
	const fresh = () => `/api/sets/${randomUUID()}`;
	for (const [path, body] of [
		[fresh(), { ...newSet(entryId, at), startedAt: later }],
		[fresh(), { ...newSet(entryId, at), createdAt: later }],
		[set, { stoppedAt: later, at }],
		[entry, { finishedAt: later, at }],
		[entry, { startedAt: later, at }]
	] as const) {
		const response = await patch(server.url, path, body);
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({
			error: 'Ceasul telefonului e înaintea celui al aplicației.',
			code: 'ahead'
		});
	}
	// What can never be right isn't told to wait.
	const wrong = await patch(server.url, set, { stoppedAt: later, reps: 500, at });
	expect(await wrong.json()).toEqual(REFUSED);
});

test('a set before its entry is told to wait, and an unknown exercise is refused', async ({
	server
}) => {
	const at = Date.now();
	const orphan = await patch(server.url, `/api/sets/${randomUUID()}`, newSet(randomUUID(), at));
	expect(orphan.status).toBe(409);
	expect(await orphan.json()).toEqual({
		error: 'Exercițiul acestui set nu a ajuns încă.',
		code: 'missing_parent'
	});
	const ghost = await patch(server.url, `/api/entries/${randomUUID()}`, {
		...newEntry(at),
		exerciseId: 'ghost'
	});
	expect(ghost.status).toBe(400);
	expect(await ghost.json()).toEqual({ error: 'Exercițiul nu există.' });
});

test('the sound of the rest is stored', async ({ server }) => {
	const answer = await patch(server.url, '/api/settings', { restSound: false });
	expect(answer.status).toBe(200);
	expect(await answer.json()).toEqual({ restSound: false });
	expect((await get(server, '/api/state')).body).toMatchObject({ restSound: false });
	for (const body of [{}, { restSound: 'da' }, { restSound: true, other: 1 }]) {
		expect((await patch(server.url, '/api/settings', body)).status).toBe(400);
	}
});

test('what a new entry starts from', async ({ server }) => {
	const NOT_FOUND = { error: 'Nu găsesc exercițiul acesta.' };
	const id = randomUUID();
	expect((await get(server, `/api/log/${id}?exercise=pushup`)).body).toMatchObject({
		entry: null,
		exercise: { id: 'pushup' },
		last: null,
		weights: [],
		barCounted: true
	});
	for (const query of ['', '?exercise=ghost']) {
		const { status, body } = await get(server, `/api/log/${id}${query}`);
		expect([status, body]).toEqual([404, NOT_FOUND]);
	}

	const day = 24 * 60 * MIN;
	const old = Date.now() - 2 * day;
	const sets = [{ startedAt: old, stoppedAt: old + 40_000, reps: 9 }];
	const first = await seedEntry(server.url, { exerciseId: 'pushup', startedAt: old, sets });
	const later = await seedEntry(server.url, {
		exerciseId: 'pushup',
		startedAt: old + day,
		sets: [{ reps: 11 }, { reps: 12 }],
		finished: true
	});
	expect((await get(server, `/api/log/${id}?exercise=pushup`)).body).toMatchObject({
		last: { id: later.id, sets: [{ reps: 11 }, { reps: 12 }] }
	});
	expect((await get(server, `/api/log/${later.id}`)).body).toMatchObject({
		entry: { id: later.id },
		last: { id: first.id, finishedAt: old + 40_000 }
	});
	expect((await get(server, `/api/log/${first.id}`)).body).toMatchObject({ last: null });

	// A deleted entry takes no more sets, so its page must not offer to start one.
	await patch(server.url, `/api/entries/${first.id}`, { deletedAt: Date.now(), at: Date.now() });
	expect((await get(server, `/api/log/${first.id}?exercise=pushup`)).status).toBe(404);

	const bar = (await get(server, `/api/log/${id}?exercise=bench`)).body;
	expect(bar).toMatchObject({ barCounted: true });
	expect((bar as { weights: object[] }).weights[0]).toEqual({ weightG: 15_000, perEnd: [] });
	// The bar of the dumbbells isn't weighed.
	expect((await get(server, `/api/log/${id}?exercise=dbbench`)).body).toMatchObject({
		barCounted: false
	});
});

test('a change tells the open pages, a repeated request does not', async ({ server }) => {
	const events = await fetch(`${server.url}/api/events`);
	const reader = (events.body as ReadableStream<Uint8Array>).getReader();
	const decoder = new TextDecoder();
	let text = '';
	void (async () => {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) return;
			text += decoder.decode(value);
		}
	})().catch(() => {});
	const changes = () => text.split('event: changed').length - 1;

	const at = Date.now();
	const [entryId, setId] = [randomUUID(), randomUUID()];
	const steps: [string, object][] = [
		[`/api/entries/${entryId}`, newEntry(at)],
		[`/api/sets/${setId}`, newSet(entryId, at)],
		[`/api/sets/${setId}`, { reps: 5, at }],
		['/api/settings', { restSound: false }]
	];
	for (const [index, [path, body]] of steps.entries()) {
		await patch(server.url, path, body);
		await expect.poll(changes).toBe(index + 1);
	}
	for (const [path, body] of steps.slice(0, 3)) await patch(server.url, path, body);
	await patch(server.url, `/api/sets/${setId}`, { reps: 6, at });
	await expect.poll(changes).toBe(5);
	await reader.cancel();
});
