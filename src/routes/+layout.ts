import { browser } from '$app/env';
import { syncClock } from '#lib/client/clock.js';
import { fellBack } from '#lib/client/net.svelte.js';
import type { AppState } from '#lib/domain/log.js';
import type { LayoutLoad } from './$types';

/** The last good answer, only in the browser: the server has other visitors. */
let kept: AppState | undefined;

// Universal, never `+layout.server.ts`: when a server `load` of the root can't be read,
// SvelteKit reloads the page, and Chrome's own error replaces the app.
export const load: LayoutLoad = async ({ fetch }) => {
	const sentAt = Date.now();
	try {
		const response = await fetch('/api/state');
		if (!response.ok) throw new Error(`/api/state: ${response.status}`);
		const state = (await response.json()) as AppState;
		if (browser) {
			// The first answer came with the page, nobody knows how long ago.
			syncClock(state.serverNow, kept ? sentAt : undefined);
			kept = state;
		}
		return state;
	} catch (error) {
		if (!kept) throw error;
		fellBack();
		return kept;
	}
};
