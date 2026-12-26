// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { AppState } from '#lib/domain/log.js';

declare global {
	namespace App {
		interface Error {
			message: string;
			/** The laptop didn't answer; the page says so and offers to try again. */
			offline?: boolean;
		}
		// interface Locals {}
		interface PageData {
			/** Returned by the `load` of a page that hides the tabs. */
			hideTabs?: boolean;
			/** From the root layout, so on every page. */
			tz?: AppState['tz'];
			openLast?: AppState['openLast'];
			open?: AppState['open'];
			exercises?: AppState['exercises'];
			restSound?: AppState['restSound'];
		}
		// interface PageState {}
		// interface Platform {}
	}
}
