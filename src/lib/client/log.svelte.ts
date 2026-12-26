import { browser } from '$app/env';
import { page } from '$app/state';
import { dismissToast, showError, showUndo } from '#lib/components/ui/toasts.js';
import { mergeLog, type QueueItem } from '#lib/domain/log-merge.js';
import {
	openEntry,
	type EntryChanges,
	type EntryWithSets,
	type LogEntry,
	type LogSet,
	type SetChanges
} from '#lib/domain/log.js';
import { now } from './clock.js';
import { compareKeys, createQueue, type Queue } from './queue.js';
import { refresh } from './sync.js';

type Kind = QueueItem['kind'];
type PendingDelete = { kind: Kind; until: number };

const TICK_MS = 5000;
/** `homegym.delete.<id>`: hidden, and deleted when the undo toast ends. */
const DELETE = 'homegym.delete.';
const UNDO_MS = 8000;
/** How long after its toast a delete waits for the page that began it. */
const ABANDONED_MS = 2000;

let queue: Queue | undefined;
/** The deletes begun on this page, which alone may end them early, with their toasts. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing shows it
const ownDeletes = new Map<string, string>();

let ready = $state(false);
let items = $state.raw<QueueItem[]>([]);
let sent = $state.raw<QueueItem[]>([]);
let hidden = $state.raw<string[]>([]);
let answers = $state.raw<{ entries: LogEntry[]; sets: LogSet[] }>({ entries: [], sets: [] });
let failing = $state(false);
/** Moves every few seconds, so an entry finishes on screen without a reload. */
let time = $state(0);

function getQueue(): Queue {
	return (queue ??= createQueue({
		storage: localStorage,
		fetch: (...args) => fetch(...args),
		locks: navigator.locks,
		onchange: read,
		onanswer: keepAnswer,
		onreject: showError,
		// Its `changed` may have come before the item was gone.
		onvanish: () => void refresh()
	}));
}

/** Everything local, as it is in the storage now. */
function read(): void {
	// The queue reads itself while it is being made.
	if (!queue) return;
	items = queue.items();
	sent = queue.sent();
	failing = queue.failing;
	hidden = pendingDeletes().map(([id]) => id);
	time = now();
}

function keepAnswer(kind: Kind, record: LogEntry | LogSet): void {
	const others = <R extends { id: string }>(records: R[]) =>
		records.filter(({ id }) => id !== record.id);
	answers =
		kind === 'entry'
			? { ...answers, entries: [...others(answers.entries), record as LogEntry] }
			: { ...answers, sets: [...others(answers.sets), record as LogSet] };
}

function pendingDeletes(): [id: string, PendingDelete][] {
	return Object.keys(localStorage)
		.filter((key) => key.startsWith(DELETE))
		.flatMap((key) => {
			const found = pendingDelete(key.slice(DELETE.length));
			return found ? [[key.slice(DELETE.length), found]] : [];
		});
}

function pendingDelete(id: string): PendingDelete | null {
	try {
		return JSON.parse(localStorage.getItem(DELETE + id) ?? 'null') as PendingDelete | null;
	} catch {
		// Unreadable, so nobody can tell what to delete: the record comes back.
		localStorage.removeItem(DELETE + id);
		return null;
	}
}

/** The undo is over: the delete goes to the queue, unless another page took care of it. */
function finishDelete(id: string): void {
	ownDeletes.delete(id);
	const pending = pendingDelete(id);
	if (!pending) return;
	const at = now();
	getQueue().add({ kind: pending.kind, id, changes: { deletedAt: at }, at });
	localStorage.removeItem(DELETE + id);
	read();
}

function undoDelete(id: string): void {
	ownDeletes.delete(id);
	if (!pendingDelete(id)) {
		showError('Era deja șters.');
		return;
	}
	localStorage.removeItem(DELETE + id);
	read();
}

/** The log as this device knows it, and the only way to change it. */
export const log = {
	/** False until the queue was read, so also on the server. */
	get ready(): boolean {
		return ready;
	},
	/** The time that moves what is shown: every few seconds, and when the page is seen again. */
	get now(): number {
		return browser && ready ? time : now();
	},
	/** The data of a page with everything local over it. An entry may be in `base` twice. */
	view(base: (EntryWithSets | null)[]): EntryWithSets[] {
		return mergeLog(
			base.filter((entry) => entry !== null),
			{
				answers,
				queue: [...sent, ...items].sort((a, b) => compareKeys(a.key, b.key)),
				hidden
			},
			log.now,
			page.data.tz!
		);
	},
	/** The entry that is going on, on any device. */
	get open(): EntryWithSets | null {
		return openEntry(log.view([page.data.open ?? null]));
	},
	/** `at` is the moment of the change, from `now()`; one action gives the same to all its writes. */
	writeEntry(id: string, changes: EntryChanges, at = now()): void {
		getQueue().add({ kind: 'entry', id, changes, at });
	},
	writeSet(id: string, changes: SetChanges, at = now()): void {
		getQueue().add({ kind: 'set', id, changes, at });
	},
	/** Hides it now, and deletes it when the toast with `message` ends without "Anulează". */
	remove(kind: Kind, id: string, message: string): void {
		const pending: PendingDelete = { kind, until: now() + UNDO_MS };
		localStorage.setItem(DELETE + id, JSON.stringify(pending));
		getQueue();
		read();
		ownDeletes.set(
			id,
			showUndo({ message, onundo: () => undoDelete(id), onexpire: () => finishDelete(id) })
		);
	},
	/**
	 * Called just before the data is read again. Once that succeeded, the function
	 * it returns forgets what was known by then: the new data has it. What came
	 * later may be missing from that data, and stays.
	 */
	refreshStarted(): () => void {
		read();
		const known = answers;
		const keys = sent.map(({ key }) => key);
		return () => {
			const sets = answers.sets.filter((set) => !known.sets.includes(set));
			// The server calls no entry open before its first set arrived, so the new data may
			// lack the entry of a set that is still on its way.
			const waiting = [...sent.filter(({ key }) => !keys.includes(key)), ...items];
			const needed = [
				...sets.map(({ entryId }) => entryId),
				...waiting.flatMap(({ kind, changes }) => (kind === 'set' ? (changes.entryId ?? []) : []))
			];
			answers = {
				entries: answers.entries.filter(
					(entry) => !known.entries.includes(entry) || needed.includes(entry.id)
				),
				sets
			};
			queue?.forgetSent(
				sent
					.filter(
						({ key, kind, id }) => keys.includes(key) && !(kind === 'entry' && needed.includes(id))
					)
					.map(({ key }) => key)
			);
			read();
		};
	},
	/** Something hasn't reached the laptop yet. */
	get waiting(): boolean {
		return items.length > 0;
	},
	get waitingSets(): number {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- made anew each time
		return new Set(items.filter(({ kind }) => kind === 'set').map(({ id }) => id)).size;
	},
	get failing(): boolean {
		return failing;
	},
	retry(): void {
		queue?.wake();
	}
};

/** Reads what an earlier page left and keeps the log up to date; from `startSync`. */
export function startLog(): () => void {
	getQueue();
	const tick = () => {
		for (const [id, { until }] of pendingDeletes()) {
			const toast = ownDeletes.get(id);
			// This page's own end with their toast, however long that is held. Out of sight the
			// toast stands still, and the other devices would wait for this one to be looked at.
			if (toast !== undefined && document.visibilityState === 'visible') continue;
			// Else its page is gone without a word.
			if (now() <= until + ABANDONED_MS) continue;
			finishDelete(id);
			if (toast !== undefined) dismissToast(toast);
		}
		read();
	};
	tick();
	ready = true;
	const timer = setInterval(tick, TICK_MS);
	const onhide = () => {
		for (const id of [...ownDeletes.keys()]) finishDelete(id);
		if (items.length > 0) queue?.wake();
	};
	const onstorage = ({ key }: StorageEvent) => {
		if (key === null || key.startsWith(DELETE)) read();
	};
	document.addEventListener('visibilitychange', tick);
	window.addEventListener('pagehide', onhide);
	window.addEventListener('storage', onstorage);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', tick);
		window.removeEventListener('pagehide', onhide);
		window.removeEventListener('storage', onstorage);
		queue?.stop();
		queue = undefined;
		ready = false;
	};
}
