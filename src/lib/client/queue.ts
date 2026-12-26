import type { LogEntry, LogSet } from '#lib/domain/log.js';
import type { QueueItem } from '#lib/domain/log-merge.js';

/**
 * Changes of the log on their way to the server. Each is in `localStorage`
 * before anything else happens, and leaves it only after the server answered.
 *
 * One storage key per item, `homegym.queue.<number>-<tab>-<revision>`, never
 * written twice: a change to a waiting item adds the next revision and then
 * removes the old one. So a tab that has just sent an item removes exactly what
 * it sent, never a change that another tab made meanwhile.
 */

const PREFIX = 'homegym.queue.';
const REJECTED = 'homegym.rejected.';
const LOCK = 'homegym.queue';

const GATHER_MS = 250;
const TIMEOUT_MS = 8000;
const LOCK_MS = 10_000;
const RETRY_MS = [2000, 5000, 10_000, 30_000];
const PARENT_TRIES = 5;
/** How often a change whose time is ahead of the laptop's clock is tried again. */
const AHEAD_MS = 30_000;

type Kind = QueueItem['kind'];
type Distribute<T> = T extends unknown ? Omit<T, 'key'> : never;
export type QueueChange = Distribute<QueueItem>;
type Outcome = 'empty' | 'done' | 'retry';

export type Queue = {
	/** Waiting in storage, in order. */
	items(): QueueItem[];
	/** Sent by another tab, which alone got the answer; still to be shown. */
	sent(): QueueItem[];
	forgetSent(keys: string[]): void;
	add(change: QueueChange): void;
	/** Tries at once, instead of waiting for the next turn. */
	wake(): void;
	/** The laptop doesn't answer, or doesn't take something yet. */
	readonly failing: boolean;
	stop(): void;
};

function parts(key: string): { number: number; tab: string; revision: number } {
	const [number, tab, revision] = key.split('-');
	return { number: Number(number), tab, revision: Number(revision) };
}

export function compareKeys(a: string, b: string): number {
	const [x, y] = [parts(a), parts(b)];
	return x.number - y.number || x.revision - y.revision || (x.tab < y.tab ? -1 : 1);
}

function parse(key: string, text: string): QueueItem | null {
	try {
		const { kind, id, changes, at } = JSON.parse(text) as Partial<QueueItem>;
		const isValid =
			(kind === 'entry' || kind === 'set') &&
			typeof id === 'string' &&
			typeof changes === 'object' &&
			changes !== null &&
			typeof at === 'number';
		return isValid ? ({ key, kind, id, changes, at } as QueueItem) : null;
	} catch {
		return null;
	}
}

const isSame = (a: { kind: Kind; id: string }, b: { kind: Kind; id: string }) =>
	a.kind === b.kind && a.id === b.id;

export function createQueue({
	storage,
	fetch,
	locks,
	onchange,
	onanswer,
	onreject,
	onvanish
}: {
	storage: Storage;
	fetch: typeof globalThis.fetch;
	locks: LockManager | undefined;
	/** Something in the queue changed, here or in another tab. */
	onchange: () => void;
	onanswer: (kind: Kind, record: LogEntry | LogSet) => void;
	onreject: (message: string) => void;
	/** Another tab sent something: only a refresh brings its answer. */
	onvanish: () => void;
}): Queue {
	const tab = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
	/** What the last reading found, to see what other tabs took away since. */
	let known = new Map<string, QueueItem>();
	/** Taken away by this tab. */
	const removed = new Set<string>();
	const sentElsewhere = new Map<string, QueueItem>();

	let lastNumber = 0;
	let lastAdded = -Infinity;
	let sending: string | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let busy = false;
	let woken = false;
	let stopped = false;
	let failing = false;
	let failures = 0;
	const parentTries = new Map<string, number>();
	/** Refused for now, because their time is ahead of the laptop's clock. */
	const ahead = new Set<string>();
	let aheadTimer: ReturnType<typeof setTimeout> | undefined;

	function remove(key: string) {
		removed.add(key);
		storage.removeItem(PREFIX + key);
	}

	/** The copy comes first, so that other tabs see why the item is gone. */
	function reject(key: string, text: string) {
		store(REJECTED + key, text);
		remove(key);
	}

	/** When the storage is full, old copies of refused items make room for new sets. */
	function store(key: string, text: string) {
		try {
			storage.setItem(key, text);
		} catch {
			for (const old of storedKeys(REJECTED)) storage.removeItem(REJECTED + old);
			storage.setItem(key, text);
		}
	}

	function storedKeys(prefix: string): string[] {
		return Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '')
			.filter((key) => key.startsWith(prefix))
			.map((key) => key.slice(prefix.length));
	}

	function read(): QueueItem[] {
		const items: QueueItem[] = [];
		for (const key of storedKeys(PREFIX).sort(compareKeys)) {
			const text = storage.getItem(PREFIX + key);
			if (text === null) continue;
			const item = parse(key, text);
			if (item) items.push(item);
			else reject(key, text);
		}

		const before = known;
		known = new Map(items.map((item) => [item.key, item]));
		let vanished = false;
		for (const [key, item] of before) {
			if (known.has(key) || removed.delete(key)) continue;
			const { number, revision } = parts(key);
			const isReplaced = items.some((other) => {
				const newer = parts(other.key);
				return isSame(other, item) && newer.number === number && newer.revision > revision;
			});
			if (isReplaced || storage.getItem(REJECTED + key) !== null) continue;
			sentElsewhere.set(key, item);
			vanished = true;
		}
		if (vanished) onvanish();
		return items;
	}

	function add(change: QueueChange) {
		const items = read();
		// Without the fields that say nothing, which would hide those of the waiting item.
		const changes = JSON.parse(JSON.stringify(change.changes)) as object;
		const waiting = items.findLast((item) => isSame(item, change) && item.key !== sending);
		const write = (key: string, value: object) => {
			const { kind, id } = change;
			store(PREFIX + key, JSON.stringify({ kind, id, ...value }));
		};
		if (waiting) {
			const [number] = waiting.key.split('-');
			write(`${number}-${tab}-${parts(waiting.key).revision + 1}`, {
				changes: { ...waiting.changes, ...changes },
				at: Math.max(waiting.at, change.at)
			});
			remove(waiting.key);
		} else {
			// Above every waiting one, so the order holds even if the clock of the phone jumps back.
			const last = items.at(-1);
			lastNumber = Math.max(Date.now(), lastNumber + 1, last ? parts(last.key).number + 1 : 0);
			write(`${String(lastNumber).padStart(16, '0')}-${tab}-0`, { changes, at: change.at });
		}
		lastAdded = Date.now();
		// While the server doesn't answer, the next try is already planned.
		if (!failing) schedule(GATHER_MS);
		onchange();
	}

	function schedule(ms: number) {
		clearTimeout(timer);
		if (!stopped) timer = setTimeout(() => void run(), ms);
	}

	async function run() {
		if (busy || stopped) return;
		clearTimeout(timer);
		busy = true;
		woken = false;
		const outcome = sendable().length > 0 ? await withLock(sendFirst) : 'empty';
		busy = false;
		if (stopped) return;
		const wasFailing = failing;
		failing = outcome === 'retry';
		if (failing) {
			const delay = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
			failures += 1;
			// Someone called while this try was failing: maybe the server is back since.
			schedule(woken ? 0 : delay);
		} else {
			failures = 0;
			const sinceAdded = Date.now() - lastAdded;
			const gathering = sinceAdded >= 0 && sinceAdded < GATHER_MS;
			if (sendable().length > 0) schedule(gathering && !woken ? GATHER_MS - sinceAdded : 0);
		}
		if (failing !== wasFailing || outcome === 'done') onchange();
	}

	/** Only one tab sends at a time. The lock lasts one request, never a wait between tries. */
	async function withLock(send: () => Promise<Outcome>): Promise<Outcome> {
		if (!locks) return send();
		let started: Promise<Outcome> | undefined;
		const begin = () => (started ??= send());
		const patience = new AbortController();
		const giveUp = setTimeout(() => patience.abort(), LOCK_MS);
		try {
			return await locks.request<Promise<Outcome>>(LOCK, { signal: patience.signal }, () => {
				clearTimeout(giveUp);
				return begin();
			});
		} catch {
			// Either another tab took the lock from this one while it was sending, or the
			// one that holds it is stuck: a request ends long before the patience does.
			if (started) return started;
			if (stopped) return 'empty';
			return locks.request<Promise<Outcome>>(LOCK, { steal: true }, begin).catch(() => begin());
		} finally {
			clearTimeout(giveUp);
		}
	}

	/** Without the items ahead of the laptop's clock, and without those that come after them. */
	function sendable(): QueueItem[] {
		const waiting = new Set<string>();
		return read().filter((item) => {
			const { key, kind, id, changes } = item;
			const parent = kind === 'set' ? changes.entryId : undefined;
			const waits = ahead.has(key) || waiting.has(id) || (parent && waiting.has(parent));
			if (waits) waiting.add(id);
			return !waits;
		});
	}

	function putAhead(key: string) {
		ahead.add(key);
		aheadTimer ??= setTimeout(retryAhead, AHEAD_MS);
	}

	/** By now their time may have passed. */
	function retryAhead() {
		clearTimeout(aheadTimer);
		aheadTimer = undefined;
		ahead.clear();
		void run();
	}

	/** Sends the first item that can be sent. Never throws. */
	async function sendFirst(): Promise<Outcome> {
		const item = stopped ? undefined : sendable()[0];
		if (!item) return 'empty';
		sending = item.key;
		try {
			const { status, body } = await request(item);
			// A closed page: the next one sends the item again.
			if (stopped) return 'empty';
			return settle(item, status, body);
		} catch {
			return 'retry';
		} finally {
			sending = null;
		}
	}

	async function request({ kind, id, changes, at }: QueueItem) {
		const response = await fetch(`/api/${kind === 'entry' ? 'entries' : 'sets'}/${id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ ...changes, at }),
			// So that the last tap leaves even if the page is closed.
			keepalive: true,
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		const text = await response.text();
		let body: unknown = null;
		try {
			body = JSON.parse(text);
		} catch {
			// Not from the app, or cut short; the status decides.
		}
		return { status: response.status, body };
	}

	function settle(item: QueueItem, status: number, body: unknown): Outcome {
		if (status === 200) {
			// Anything else than the stored record doesn't prove that it was stored.
			if ((body as { id?: unknown } | null)?.id !== item.id) return 'retry';
			// Before the removal, so nobody reads the old value in between.
			onanswer(item.kind, body as LogEntry | LogSet);
			remove(item.key);
			parentTries.delete(item.key);
			return 'done';
		}
		const { error, code } = (body ?? {}) as { error?: unknown; code?: unknown };
		if (status === 409 && code === 'missing_parent') {
			const tries = parentTries.get(item.key) ?? 0;
			parentTries.set(item.key, tries + 1);
			if (tries < PARENT_TRIES) return 'retry';
		} else if (code === 'ahead') {
			putAhead(item.key);
			return 'done';
		} else if (status < 400 || status >= 500 || status === 408 || status === 429) {
			return 'retry';
		}
		parentTries.delete(item.key);
		refuse(item);
		onreject(typeof error === 'string' ? error : 'Modificarea nu s-a salvat.');
		return 'done';
	}

	/** With an entry that can't be created go its waiting sets. */
	function refuse(item: QueueItem) {
		const isNewEntry = item.kind === 'entry' && item.changes.exerciseId !== undefined;
		const gone = new Set([item.id]);
		for (const other of read()) {
			if (isNewEntry && other.kind === 'set' && other.changes.entryId === item.id) {
				gone.add(other.id);
			}
			if (other.key !== item.key && !(isNewEntry && gone.has(other.id))) continue;
			const { key, ...rest } = other;
			reject(key, JSON.stringify(rest));
		}
	}

	function onstorage({ key }: StorageEvent) {
		if (key !== null && !key.startsWith(PREFIX)) return;
		onchange();
		// The other tab sends it, unless it is closed before.
		if (!failing && !busy) schedule(GATHER_MS);
	}

	// `localStorage` tells only the other tabs.
	globalThis.addEventListener?.('storage', onstorage);
	schedule(0);

	return {
		items: read,
		sent: () => [...sentElsewhere.values()].sort((a, b) => compareKeys(a.key, b.key)),
		forgetSent: (keys) => {
			for (const key of keys) sentElsewhere.delete(key);
		},
		add,
		wake: () => {
			woken = true;
			retryAhead();
		},
		get failing() {
			return failing || ahead.size > 0;
		},
		stop: () => {
			stopped = true;
			clearTimeout(timer);
			clearTimeout(aheadTimer);
			globalThis.removeEventListener?.('storage', onstorage);
		}
	};
}
