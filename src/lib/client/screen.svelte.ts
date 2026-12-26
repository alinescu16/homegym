import { createContext } from 'svelte';
import { page } from '$app/state';

/**
 * One of the screens of the tabs. Those beside the one that is shown stand ready off the screen,
 * still, for the finger that brings them.
 */
export type Screen = {
	/** Whether it is the one that is shown. */
	readonly isShown: boolean;
	/** Its address; that of the browser once it is shown. */
	readonly url: typeof page.url;
};

const [get, set] = createContext<Screen>();

export const setScreen = set;

/** The screen that a component is on; any other page is one that is shown. */
export function getScreen(): Screen {
	try {
		return get();
	} catch {
		return {
			isShown: true,
			get url() {
				return page.url;
			}
		};
	}
}
