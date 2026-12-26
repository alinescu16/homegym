import { preloadCode, refreshAll } from '$app/navigation';
import { page } from '$app/state';
import { log, startLog } from './log.svelte.js';
import { fallbacks, probe } from './net.svelte.js';
import { PRELOADED_ROUTES } from './routes.js';

const SPACING_MS = 200;
const RECONNECT_MS = 5000;

/** `reads` is false until the data is being read: a call before that needs no other run. */
let current: { promise: Promise<void>; reads: boolean } | undefined;
let next: Promise<void> | undefined;
let lastStart = -Infinity;

/**
 * Reads the data of the page again, once the laptop answers; without it the page
 * stays as it is. The only way to reload data after a change. A call while the
 * data is being read makes one more run, whose promise it gets.
 */
export function refresh(): Promise<void> {
	if (!current) return start();
	if (!current.reads) return current.promise;
	return (next ??= current.promise.then(() => {
		next = undefined;
		return start();
	}));
}

/** Ends with the reading of data that is under way, if any. */
export function lastRead(): Promise<void> {
	return current?.reads ? current.promise : Promise.resolve();
}

function start(): Promise<void> {
	const run = { promise: Promise.resolve(), reads: false };
	current = run;
	run.promise = readAgain(run).finally(() => {
		if (current === run) current = undefined;
	});
	return run.promise;
}

async function readAgain(run: { reads: boolean }): Promise<void> {
	const pause = lastStart + SPACING_MS - performance.now();
	if (pause > 0) await new Promise((done) => setTimeout(done, pause));
	lastStart = performance.now();
	if (!(await probe())) return;
	run.reads = true;
	const forget = log.refreshStarted();
	const before = fallbacks();
	try {
		await refreshAll();
	} catch {
		return;
	}
	if (fallbacks() === before && !page.error) forget();
}

/** Keeps this page in step with the others and with the laptop; from the root layout. */
export function startSync(): () => void {
	const stopLog = startLog();
	let events: EventSource;
	let isBehind = false;
	let reconnecting: ReturnType<typeof setTimeout> | undefined;

	const catchUp = () => {
		log.retry();
		void refresh();
	};
	const connect = () => {
		clearTimeout(reconnecting);
		events?.close();
		events = new EventSource('/api/events');
		events.addEventListener('changed', catchUp);
		events.addEventListener('open', () => {
			// What changed during the break was told to nobody.
			if (isBehind) catchUp();
			isBehind = false;
		});
		events.addEventListener('error', () => {
			isBehind = true;
			// After an answer that isn't a stream the browser doesn't try again by itself.
			if (events.readyState === EventSource.CLOSED) {
				clearTimeout(reconnecting);
				reconnecting = setTimeout(connect, RECONNECT_MS);
			}
		});
	};
	// While the phone slept the connection may have died without a sign.
	const comeBack = () => {
		if (document.visibilityState !== 'visible') return;
		isBehind = true;
		connect();
		catchUp();
	};

	connect();
	document.addEventListener('visibilitychange', comeBack);
	window.addEventListener('online', comeBack);
	for (const id of PRELOADED_ROUTES) void preloadCode(id).catch(() => {});
	return () => {
		clearTimeout(reconnecting);
		events.close();
		document.removeEventListener('visibilitychange', comeBack);
		window.removeEventListener('online', comeBack);
		stopLog();
	};
}
