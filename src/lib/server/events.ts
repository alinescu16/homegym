/** Server-sent events that tell open pages to reload their data. */

type Connection = ReadableStreamDefaultController<Uint8Array>;

type Hub = { connections: Set<Connection>; ping?: ReturnType<typeof setInterval> | undefined };

// On `globalThis`, so a dev reload doesn't orphan the open connections.
const store = globalThis as typeof globalThis & { homegymEvents?: Hub };
const hub = (store.homegymEvents ??= { connections: new Set() });

const PING_MS = 25_000;
const encoder = new TextEncoder();

function remove(connection: Connection): void {
	hub.connections.delete(connection);
	if (hub.connections.size === 0) {
		clearInterval(hub.ping);
		hub.ping = undefined;
	}
}

function send(connection: Connection, text: string): void {
	try {
		connection.enqueue(encoder.encode(text));
	} catch {
		remove(connection);
	}
}

function broadcast(text: string): void {
	for (const connection of hub.connections) send(connection, text);
}

export function eventStream(): Response {
	let connection: Connection;
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			connection = controller;
			hub.connections.add(connection);
			hub.ping ??= setInterval(() => broadcast(': ping\n\n'), PING_MS);
			// Sends the headers at once, so the page knows it is connected.
			send(connection, ': ok\n\n');
		},
		cancel() {
			remove(connection);
		}
	});
	return new Response(body, {
		headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }
	});
}

/** Every write endpoint calls this after it commits. */
export function notifyChanged(): void {
	broadcast('event: changed\ndata: {}\n\n');
}

export function connectionCount(): number {
	return hub.connections.size;
}
