import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';
import { net, setReachable } from '#lib/client/net.svelte.js';

const TIMEOUT_MS = 5000;
/** One navigation makes up to three reads in a row; the laptop is known to be away. */
const UNREACHABLE_TIMEOUT_MS = 1000;

const isTimeout = (error: unknown) =>
	error instanceof DOMException && error.name === 'TimeoutError';

// SvelteKit reads its data through `window.fetch`, without a limit of time.
export const init: ClientInit = () => {
	const original = window.fetch.bind(window);
	window.fetch = async (input, options) => {
		const signal =
			options?.signal ?? AbortSignal.timeout(net.reachable ? TIMEOUT_MS : UNREACHABLE_TIMEOUT_MS);
		try {
			const response = await original(input, { ...options, signal });
			setReachable(true);
			return response;
		} catch (error) {
			// Not for a request given up by the page itself.
			if (error instanceof TypeError || isTimeout(error)) setReachable(false);
			throw error;
		}
	};
};

export const handleError: HandleClientError = ({ error }) => {
	// A mistake in the code is a TypeError too.
	const isRefused = error instanceof TypeError && (!net.reachable || /fetch/i.test(error.message));
	if (isRefused || isTimeout(error)) return { message: 'Aplicația nu răspunde', offline: true };
	return { message: 'Ceva n-a mers' };
};
