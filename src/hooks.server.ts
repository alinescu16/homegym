import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { stopClaude } from '#lib/server/advice/runner.js';
import { getBackups } from '#lib/server/backup.js';
import { failPending } from '#lib/server/db/advice.js';
import { getDb } from '#lib/server/db/index.js';
import { getEnv } from '#lib/server/env.js';
import { checkHost, checkMutation, compress } from '#lib/server/http.js';
import { catalog } from '#lib/server/library.js';

// Runs before the port opens: a bad environment or database stops the start.
export const init: ServerInit = () => {
	getEnv();
	// Before the database adds its own: Claude is stopped while there still is one.
	process.once('sveltekit:shutdown', stopClaude);
	failPending(getDb(), Date.now());
	// A problem in the exercise data is logged and never stops the start.
	catalog();
	const backups = getBackups();
	process.once('sveltekit:shutdown', () => backups.stop());
	backups.start();
};

export const handle: Handle = async ({ event, resolve }) => {
	const response =
		checkHost(event.url.hostname, getEnv().host, getEnv().allowedHosts) ??
		checkMutation(event.request, event.url.host) ??
		(await resolve(event));
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'no-referrer');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set(
		'Permissions-Policy',
		'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
	);
	// A page brought back by the browser would show an old `serverNow`.
	if (response.headers.get('Content-Type')?.startsWith('text/html')) {
		response.headers.set('Cache-Control', 'no-store');
	}
	return compress(event.request, response);
};
