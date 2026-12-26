import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { connectionCount, eventStream, notifyChanged } from './events.js';

let readers: ReadableStreamDefaultReader<Uint8Array>[] = [];

function connect() {
	const response = eventStream();
	const reader = (response.body as ReadableStream<Uint8Array>).getReader();
	readers.push(reader);
	return { response, reader };
}

async function read(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
	return new TextDecoder().decode((await reader.read()).value);
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(async () => {
	await Promise.all(readers.map((reader) => reader.cancel()));
	readers = [];
	vi.useRealTimers();
});

test('answers with an event stream that opens at once', async () => {
	const { response, reader } = connect();
	expect(response.headers.get('content-type')).toBe('text/event-stream');
	expect(response.headers.get('cache-control')).toBe('no-store');
	expect(await read(reader)).toBe(': ok\n\n');
});

test('tells every open page about a change and pings every 25 s', async () => {
	const all = [connect().reader, connect().reader];
	for (const reader of all) await read(reader);
	notifyChanged();
	for (const reader of all) expect(await read(reader)).toBe('event: changed\ndata: {}\n\n');
	await vi.advanceTimersByTimeAsync(25_000);
	for (const reader of all) expect(await read(reader)).toBe(': ping\n\n');
});

test('forgets a closed connection', async () => {
	const first = connect().reader;
	connect();
	expect(connectionCount()).toBe(2);
	await first.cancel();
	expect(connectionCount()).toBe(1);
	expect(() => notifyChanged()).not.toThrow();
});

test('runs no timer while nobody is connected', async () => {
	const { reader } = connect();
	expect(vi.getTimerCount()).toBe(1);
	await reader.cancel();
	expect(connectionCount()).toBe(0);
	expect(vi.getTimerCount()).toBe(0);
});
