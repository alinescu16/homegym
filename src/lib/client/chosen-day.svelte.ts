import { goto } from '$app/navigation';
import { page } from '$app/state';
import { dayOf } from '#lib/domain/day.js';
import { choiceQuery, chosenDay, chosenMonth, monthOf } from '#lib/domain/day-choice.js';
import { log } from './log.svelte.js';
import { getScreen } from './screen.svelte.js';
import { refresh } from './sync.js';

/** The day and the month chosen in the calendar of a page, kept in its address. */
export class ChosenDay {
	#screen = getScreen();
	/** What the page has read: see `readHistory`. */
	#data: () => { tz: string; month: string };

	constructor(data: () => { tz: string; month: string }) {
		this.#data = data;
	}

	readonly today = $derived.by(() => dayOf(log.now, this.#data().tz));
	/** Both change at once; the address follows. */
	day = $derived(chosenDay(this.#screen.url.searchParams.get('zi'), this.today));
	month = $derived(chosenMonth(this.#screen.url.searchParams.get('luna'), this.day, this.today));

	pick = (day: string): void => this.#choose(day, monthOf(day));
	show = (month: string): void => this.#choose(this.day, month);

	#choose(day: string, month: string) {
		this.day = day;
		this.month = month;
		void this.#write(page.url.pathname + choiceQuery(day, month, this.today), month);
	}

	async #write(href: string, month: string) {
		await goto(href, { replace: true, reset: false });
		// An address written by hand may lack the month, and then its change isn't seen.
		if (this.month === month && this.#data().month !== month) await refresh();
	}
}
