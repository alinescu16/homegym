import { onDestroy } from 'svelte';
import type { Warning } from '#lib/domain/rules.js';
import { save } from './save.js';

/**
 * The warning of growing too fast, which is said once: not again in the week in which it was
 * put away, or, with `canFollow`, in which the plan was changed so that it went. Create it in
 * a component.
 */
export class GrowthWarning {
	#dismissed = $state(false);
	#seen = false;
	#shown = false;

	constructor(warnings: () => Warning[], { canFollow }: { canFollow: boolean }) {
		if (!canFollow) return;
		$effect(() => {
			this.#shown = warnings().some(({ id }) => id === 'too_fast');
			this.#seen ||= this.#shown;
		});
		// Only when the page is left: until then a removed exercise can still come back.
		onDestroy(() => {
			if (this.#seen && !this.#shown && !this.#dismissed) this.#send();
		});
	}

	get dismissed(): boolean {
		return this.#dismissed;
	}

	dismiss = (): void => {
		this.#dismissed = true;
		this.#send();
	};

	#send(): void {
		void save('PATCH', '/api/settings', { quietGrowth: true });
	}
}
