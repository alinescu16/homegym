import { showError } from '#lib/components/ui/toasts.js';
import { probe } from './net.svelte.js';
import { lastRead, refresh } from './sync.js';

const TIMEOUT_MS = 8000;

const RETRY_MS = [2000, 5000, 10_000, 30_000];

let waiting = 0;
let reloading = false;
let last: Promise<unknown> = Promise.resolve();

/** True while a change is on its way: the page's own values are newer than `data`. */
export function isSaving(): boolean {
	return waiting > 0;
}

/**
 * Sends one change of the settings, after those already waiting. Gives the
 * stored record, or `null` after showing why it failed: the caller then puts
 * back the value from `data`. Not for the log, which has its own queue.
 */
export function save<T>(
	method: 'PUT' | 'PATCH' | 'DELETE' | 'POST',
	url: string,
	body?: unknown
): Promise<T | null> {
	waiting += 1;
	const result = last.then(async () => {
		const { value, answered } = await send(method, url, body);
		// What is being read since before this answer is older than the screen.
		if (answered && waiting === 1) await lastRead();
		waiting -= 1;
		if (waiting === 0) {
			if (answered) void refresh();
			else void reloadWhenBack();
		}
		return value as T | null;
	});
	last = result;
	return result;
}

/**
 * After a request without an answer nobody knows what was stored: it, or those
 * before it, may have arrived. Reloading at once would only replace the page
 * with an error, so this waits for the laptop.
 */
async function reloadWhenBack(): Promise<void> {
	if (reloading) return;
	reloading = true;
	for (let tries = 0; ; tries++) {
		await new Promise((done) => setTimeout(done, RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]));
		// A newer change ends with a reload of its own, or comes back here.
		if (waiting > 0) break;
		const back = await probe();
		if (waiting > 0) break;
		if (!back) continue;
		void refresh();
		break;
	}
	reloading = false;
}

async function send(
	method: string,
	url: string,
	body: unknown
): Promise<{ value: unknown; answered: boolean }> {
	let response: Response;
	let value: unknown;
	try {
		response = await fetch(url, {
			method,
			headers: { 'content-type': 'application/json' },
			signal: AbortSignal.timeout(TIMEOUT_MS),
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
		value = await response.json().catch((error: unknown) => {
			if (error instanceof SyntaxError) return null;
			throw error;
		});
	} catch {
		showError('Aplicația nu răspunde. Modificarea nu s-a salvat.');
		return { value: null, answered: false };
	}
	if (response.ok && value !== null) return { value, answered: true };
	const sentence = (value as { error?: unknown } | null)?.error;
	showError(typeof sentence === 'string' ? sentence : 'Modificarea nu s-a salvat.');
	return { value: null, answered: true };
}
