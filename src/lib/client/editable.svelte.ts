import { untrack } from 'svelte';
import { isSaving, save } from './save.js';

/**
 * A page's own copy of a part of `data`: it changes at once, is saved after,
 * and goes back to the stored value when saving fails. Create it in a component.
 */
export class Editable<T> {
	#stored: () => T;
	#current: T = $state.raw()!;

	constructor(stored: () => T) {
		this.#stored = stored;
		this.#current = untrack(stored);
		$effect(() => {
			const next = stored();
			// While something is on its way, `data` is older than the screen. The
			// reload after the last answer runs this again.
			if (!isSaving()) this.#current = next;
		});
	}

	get current(): T {
		return this.#current;
	}

	async change(next: T, ...request: Parameters<typeof save>): Promise<void> {
		this.#current = next;
		const answer = await save(...request);
		if (answer === null && !isSaving()) this.#current = this.#stored();
	}
}
