import { DEFAULT_ORDER, toOrder, type ExerciseOrder } from '#lib/domain/exercise-order.js';

/**
 * How many exercises a row of the list has: one, or as many as the screen has room for. Kept on
 * this device. The script in `app.html` puts it on the page before anything is drawn, and
 * `layout.css` does the rest; what is here only follows it.
 */
export type PerRow = 'one' | 'more';

/** The same as in `app.html`. */
const KEY = 'homegym:per-row';

const ORDER_KEY = 'homegym:order';

let perRow = $state<PerRow>('more');
let order = $state<ExerciseOrder>(DEFAULT_ORDER);

function keep(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Full or refused: it holds until the page is loaded again.
	}
}

export const listView = {
	get perRow() {
		return perRow;
	},
	set perRow(value) {
		perRow = value;
		document.documentElement.dataset.perRow = value;
		keep(KEY, value);
	},
	/** How the list is sorted, kept on this device too. */
	get order() {
		return order;
	},
	set order(value) {
		order = value;
		keep(ORDER_KEY, value);
	},
	/** Once the page is interactive: the server doesn't know what this device keeps. */
	read() {
		perRow = document.documentElement.dataset.perRow === 'one' ? 'one' : 'more';
		try {
			order = toOrder(localStorage.getItem(ORDER_KEY)) ?? order;
		} catch {
			// Refused.
		}
	}
};
