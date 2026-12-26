import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest';
import type { EntryChanges, LogEntry, LogSet, SetChanges } from '#lib/domain/log.js';
import type { QueueItem } from '#lib/domain/log-merge.js';
import { random } from '#lib/domain/log-fixtures.js';
import { createQueue } from './queue.js';

const START = Date.UTC(2026, 11, 25, 9, 5);
const PREFIX = 'homegym.queue.';
const REJECTED = 'homegym.rejected.';

/** What a browser gives every tab: one storage, one lock manager, events for the others. */
class Browser {
	data = new Map<string, string>();
	written: string[] = [];
	tabs = new Set<Tab>();
	locks = new FakeLocks();
	hasLocks = true;

	keys = (prefix = PREFIX) => [...this.data.keys()].filter((key) => key.startsWith(prefix)).sort();
	open = (fetch: typeof globalThis.fetch) => new Tab(this, fetch);
	changed(by: Tab | null, key: string) {
		for (const tab of this.tabs) {
			if (tab === by) continue;
			queueMicrotask(() => {
				if (this.tabs.has(tab)) tab.heard(key);
			});
		}
	}
}

/** One lock, first come first served, with `signal` and `steal`. */
class FakeLocks {
	#holder: { reject: (error: Error) => void } | null = null;
	#waiting: (() => void)[] = [];
	stolen = 0;

	request = (_name: string, options: LockOptions, run: () => Promise<unknown>): Promise<unknown> =>
		new Promise((resolve, reject) => {
			const grant = () => {
				const holder = { reject };
				this.#holder = holder;
				const release = () => {
					if (this.#holder !== holder) return;
					this.#holder = null;
					this.#waiting.shift()?.();
				};
				Promise.resolve(run()).then(
					(value) => (resolve(value), release()),
					(error: Error) => (reject(error), release())
				);
			};
			if (options.steal) {
				this.stolen++;
				this.#holder?.reject(new DOMException('stolen', 'AbortError'));
				grant();
			} else if (this.#holder) {
				this.#waiting.push(grant);
				options.signal?.addEventListener('abort', () => {
					this.#waiting = this.#waiting.filter((other) => other !== grant);
					reject(new DOMException('aborted', 'AbortError'));
				});
			} else grant();
		});
	/** A page that froze while holding the lock. */
	jam = () => void this.request('', {}, () => new Promise(() => {})).catch(() => {});
}

class Tab {
	answers: (LogEntry | LogSet)[] = [];
	messages: string[] = [];
	vanished = 0;
	changes = 0;
	onanswer: (record: LogEntry | LogSet) => void = () => {};
	heard: (key: string) => void = () => {};
	storage: Storage;
	queue: ReturnType<typeof createQueue>;

	constructor(
		public browser: Browser,
		fetch: typeof globalThis.fetch
	) {
		const { data } = browser;
		this.storage = {
			get length() {
				return data.size;
			},
			key: (index) => [...data.keys()][index] ?? null,
			getItem: (key) => data.get(key) ?? null,
			setItem: (key, value) => {
				data.set(key, value);
				browser.written.push(key);
				browser.changed(this, key);
			},
			removeItem: (key) => {
				if (data.delete(key)) browser.changed(this, key);
			},
			clear: () => data.clear()
		};
		vi.stubGlobal('addEventListener', (type: string, listener: (event: object) => void) => {
			if (type === 'storage') this.heard = (key) => listener({ key });
		});
		vi.stubGlobal('removeEventListener', () => {});
		browser.tabs.add(this);
		this.queue = createQueue({
			storage: this.storage,
			fetch,
			locks: browser.hasLocks ? (browser.locks as unknown as LockManager) : undefined,
			onchange: () => {
				this.changes++;
				// As the page does: it reads again after every change.
				this.queue?.items();
			},
			onanswer: (_kind, record) => {
				this.answers.push(record);
				this.onanswer(record);
			},
			onreject: (message) => this.messages.push(message),
			onvanish: () => this.vanished++
		});
	}
	/** As when the tab is closed or killed: nothing more runs. */
	close() {
		this.browser.tabs.delete(this);
		this.queue.stop();
	}
	set = (id: string, changes: SetChanges, at = Date.now()) =>
		this.queue.add({ kind: 'set', id, changes, at });
	entry = (id: string, changes: EntryChanges, at = Date.now()) =>
		this.queue.add({ kind: 'entry', id, changes, at });
}

type Sent = { url: string; body: Record<string, unknown>; init: RequestInit };
type Reply = { status?: number; body?: unknown } | 'fails' | 'hangs';

/** A `fetch` that answers from a list, then always with 200. */
function laptop(...replies: Reply[]) {
	const sent: Sent[] = [];
	const held: (() => void)[] = [];
	const state = { hold: false };
	const fetch = vi.fn(async (url: string, init: RequestInit) => {
		const body = JSON.parse(init.body as string) as Record<string, unknown>;
		sent.push({ url, body, init });
		const reply = replies.shift() ?? {};
		if (state.hold) await new Promise<void>((done) => held.push(done));
		if (reply === 'fails') throw new TypeError('Failed to fetch');
		if (reply === 'hangs') {
			await new Promise((_, fail) => {
				init.signal!.addEventListener('abort', () =>
					fail(new DOMException('too long', 'TimeoutError'))
				);
			});
		}
		const { status = 200, body: answer } = reply as { status?: number; body?: unknown };
		return Response.json(answer ?? { id: url.split('/').at(-1), ...body, updatedAt: body.at }, {
			status
		});
	});
	const short = () => sent.map(({ url, body }) => [url.split('/').at(-1), body]);
	return {
		fetch: fetch as unknown as typeof globalThis.fetch,
		sent,
		short,
		state,
		release: () => held.shift()?.()
	};
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const changesOf = (items: QueueItem[]) => items.map(({ id, changes }) => [id, changes]);

let browser: Browser;
let limit: MockInstance<typeof AbortSignal.timeout>;
beforeEach(() => {
	vi.useFakeTimers({ now: START });
	// Its timer isn't a faked one.
	limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
		const controller = new AbortController();
		setTimeout(() => controller.abort(), ms);
		return controller.signal;
	});
	browser = new Browser();
});
afterEach(() => {
	for (const tab of browser.tabs) tab.close();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('one tab', () => {
	test('a change is stored before anything else, and leaves 250 ms after the last', async () => {
		const server = laptop();
		const tab = browser.open(server.fetch);
		tab.set('a', { reps: 5 }, START - 7);
		expect(browser.keys()).toHaveLength(1);
		expect(browser.keys()[0]).toMatch(/^homegym\.queue\.\d{16}-[^-]+-0$/);
		await wait(200);
		tab.set('a', { weightG: 1000 });
		await wait(249);
		expect(server.sent).toEqual([]);
		await wait(1);
		expect(server.sent).toHaveLength(1);
		const [{ url, body, init }] = server.sent;
		expect(url).toBe('/api/sets/a');
		expect(body).toEqual({ reps: 5, weightG: 1000, at: START + 200 });
		expect(init).toMatchObject({
			method: 'PATCH',
			keepalive: true,
			headers: { 'content-type': 'application/json' }
		});
		expect(limit).toHaveBeenCalledWith(8000);
		expect(tab.queue.items()).toEqual([]);
		expect(tab.answers).toMatchObject([{ id: 'a', reps: 5 }]);
	});

	test('one at a time, in order', async () => {
		const server = laptop();
		server.state.hold = true;
		const tab = browser.open(server.fetch);
		tab.entry('A', { note: 'x' });
		tab.set('a', { reps: 1 });
		tab.set('b', { reps: 2 });
		await wait(5000);
		expect(server.short().map(([id]) => id)).toEqual(['A']);
		server.release();
		await wait(1000);
		expect(server.short().map(([id]) => id)).toEqual(['A', 'a']);
		server.release();
		await wait(1000);
		expect(server.short().map(([id]) => id)).toEqual(['A', 'a', 'b']);
		expect(server.sent[0].url).toBe('/api/entries/A');
	});

	test('a newer change joins the waiting one, in its place', async () => {
		const server = laptop();
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 5, weightG: 10 }, 100);
		tab.set('2', { reps: 6 }, 200);
		tab.set('1', { reps: 7 }, 300);
		expect(changesOf(tab.queue.items())).toEqual([
			['1', { reps: 7, weightG: 10 }],
			['2', { reps: 6 }]
		]);
		await wait(1000);
		expect(server.short()).toEqual([
			['1', { reps: 7, weightG: 10, at: 300 }],
			['2', { reps: 6, at: 200 }]
		]);
	});

	test('a change to the one being sent waits as its own', async () => {
		const server = laptop('fails');
		server.state.hold = true;
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 5 }, 1);
		await wait(300);
		tab.set('1', { reps: 6 }, 2);
		expect(changesOf(tab.queue.items())).toEqual([
			['1', { reps: 5 }],
			['1', { reps: 6 }]
		]);
		// The first fails and is sent again; the newest change still comes last.
		server.state.hold = false;
		server.release();
		await wait(10);
		tab.set('1', { weightG: 9 }, 3);
		await wait(3000);
		expect(server.short().map(([, body]) => body)).toEqual([
			{ reps: 5, at: 1 },
			{ reps: 5, at: 1 },
			{ reps: 6, weightG: 9, at: 3 }
		]);
	});

	test.each<[string, Reply]>([
		['no network', 'fails'],
		['a timeout', 'hangs'],
		...[500, 503, 408, 429].map((status): [string, Reply] => [
			String(status),
			{ status, body: { error: 'Nu.' } }
		]),
		['an answer that is not a record', { body: 'x' }]
	])('%s: it stays, and is tried again ever more rarely', async (_name, reply) => {
		const server = laptop(...Array<Reply>(6).fill(reply), {}, reply);
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 5 });
		const lasts = reply === 'hangs' ? 8000 : 0;
		await wait(250 + lasts);
		expect(tab.queue.failing).toBe(true);
		for (const [index, seconds] of [2, 5, 10, 30, 30].entries()) {
			expect(server.sent).toHaveLength(index + 1);
			await wait(seconds * 1000 - 1);
			expect(server.sent).toHaveLength(index + 1);
			await wait(1);
			expect(server.sent).toHaveLength(index + 2);
			await wait(lasts);
			expect(tab.queue.items()).toHaveLength(1);
		}
		await wait(30_000);
		expect(tab.queue.items()).toEqual([]);
		expect(tab.queue.failing).toBe(false);
		expect(tab.messages).toEqual([]);
		// After a success the wait is short again.
		tab.set('2', { reps: 5 });
		await wait(250 + lasts + 2000);
		expect(server.sent).toHaveLength(9);
	});

	test('waking tries at once', async () => {
		const server = laptop('fails', 'fails', 'fails');
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 5 });
		await wait(250 + 2000 + 5000);
		expect(server.sent).toHaveLength(3);
		await wait(1000);
		tab.queue.wake();
		await wait(0);
		expect(server.sent).toHaveLength(4);
		expect(tab.queue.items()).toEqual([]);
	});

	test('failing is told to the page', async () => {
		const server = laptop('fails');
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 5 });
		const before = tab.changes;
		await wait(250);
		expect(tab.queue.failing).toBe(true);
		expect(tab.changes).toBeGreaterThan(before);
	});

	test('a set whose entry is missing is tried five more times', async () => {
		const missing = { status: 409, body: { error: 'Nu a ajuns.', code: 'missing_parent' } };
		const server = laptop(...Array<Reply>(6).fill(missing));
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 5 });
		tab.set('2', { reps: 6 });
		await wait(250 + 2000 + 5000 + 10_000 + 30_000);
		expect(server.sent).toHaveLength(5);
		expect(tab.messages).toEqual([]);
		await wait(30_000);
		expect(tab.messages).toEqual(['Nu a ajuns.']);
		await wait(1000);
		expect(server.short().at(-1)![0]).toBe('2');
		expect(tab.queue.items()).toEqual([]);
	});

	test.each([400, 403, 404])('%i is rejected at once, with a copy', async (status) => {
		const server = laptop({ status, body: { error: 'Nu merge.' } });
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 500 }, 7);
		const [{ key }] = tab.queue.items();
		tab.set('2', { reps: 6 });
		await wait(1000);
		expect(server.short().map(([id]) => id)).toEqual(['1', '2']);
		expect(tab.messages).toEqual(['Nu merge.']);
		expect(tab.queue.failing).toBe(false);
		expect(JSON.parse(browser.data.get(REJECTED + key)!)).toMatchObject({
			kind: 'set',
			id: '1',
			changes: { reps: 500 },
			at: 7
		});
	});

	test('with a refused new entry go its sets, in one message', async () => {
		const server = laptop({ status: 400, body: { error: 'Exercițiul nu există.' } });
		const tab = browser.open(server.fetch);
		tab.entry('A', { exerciseId: 'ghost', createdAt: 1 });
		tab.set('a', { entryId: 'A', createdAt: 1 });
		tab.set('x', { reps: 3 });
		tab.set('b', { entryId: 'A', createdAt: 2 });
		await wait(2000);
		expect(server.short().map(([id]) => id)).toEqual(['A', 'x']);
		expect(tab.messages).toEqual(['Exercițiul nu există.']);
		expect(browser.keys(REJECTED)).toHaveLength(3);
	});

	describe('a time ahead of the laptop', () => {
		const ahead = { status: 400, body: { error: 'Ceasul.', code: 'ahead' } };

		test('waits with what depends on it, and lets the rest pass', async () => {
			const server = laptop(ahead);
			const tab = browser.open(server.fetch);
			tab.entry('A', { exerciseId: 'pushup', createdAt: 1 });
			tab.set('a', { entryId: 'A', createdAt: 1 });
			tab.set('x', { reps: 3 });
			await wait(1000);
			expect(server.short().map(([id]) => id)).toEqual(['A', 'x']);
			expect(tab.messages).toEqual([]);
			expect(changesOf(tab.queue.items()).map(([id]) => id)).toEqual(['A', 'a']);
			expect(tab.queue.failing).toBe(true);

			// What comes meanwhile isn't slowed down, and a change of a waiting set waits with it.
			tab.set('y', { reps: 4 });
			tab.set('a', { reps: 9 });
			await wait(300);
			expect(server.short().map(([id]) => id)).toEqual(['A', 'x', 'y']);

			await wait(31_000);
			expect(server.short().slice(3)).toEqual([
				['A', expect.objectContaining({ exerciseId: 'pushup' })],
				['a', expect.objectContaining({ entryId: 'A', reps: 9 })]
			]);
			expect(tab.queue.items()).toEqual([]);
			expect(tab.queue.failing).toBe(false);
			expect(browser.keys(REJECTED)).toEqual([]);
		});

		test('is tried for as long as it takes, and at once when woken', async () => {
			const server = laptop(...Array<Reply>(100).fill(ahead));
			const tab = browser.open(server.fetch);
			tab.set('1', { stoppedAt: 1 });
			await wait(40 * 60_000);
			expect(tab.queue.items()).toHaveLength(1);
			const before = server.sent.length;
			expect(before).toBeGreaterThan(75);
			expect(before).toBeLessThan(85);
			tab.queue.wake();
			await wait(0);
			expect(server.sent).toHaveLength(before + 1);
			expect(tab.messages).toEqual([]);
		});
	});

	test('a refused change to an old entry takes nothing with it', async () => {
		const server = laptop({ status: 400, body: { error: 'Nu.' } });
		const tab = browser.open(server.fetch);
		tab.entry('A', { note: 'x' });
		tab.set('a', { entryId: 'A', createdAt: 1 });
		await wait(1000);
		expect(server.short().map(([id]) => id)).toEqual(['A', 'a']);
	});

	test('the answer is known before the item is gone', async () => {
		const tab = browser.open(laptop().fetch);
		let waiting = -1;
		tab.onanswer = () => (waiting = tab.queue.items().length);
		tab.set('1', { reps: 5 });
		await wait(300);
		expect(waiting).toBe(1);
		expect(tab.queue.items()).toEqual([]);
	});

	test('no key is written twice, and the order holds when the clock jumps back', async () => {
		const server = laptop('fails');
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 1 });
		vi.setSystemTime(START - 3_600_000);
		tab.set('2', { reps: 2 });
		tab.set('1', { reps: 3 });
		tab.set('3', { reps: 3 });
		expect(tab.queue.items().map(({ id }) => id)).toEqual(['1', '2', '3']);
		await wait(5000);
		tab.set('1', { reps: 4 });
		await wait(1000);
		expect(server.short().map(([id]) => id)).toEqual(['1', '1', '2', '3', '1']);
		expect(new Set(browser.written).size).toBe(browser.written.length);
	});

	test('a full storage drops old refused copies, not the new set', () => {
		const tab = browser.open(laptop().fetch);
		browser.data.set(`${REJECTED}old`, 'x');
		const setItem = tab.storage.setItem.bind(tab.storage);
		tab.storage.setItem = (key, value) => {
			if (browser.data.has(`${REJECTED}old`)) throw new DOMException('full', 'QuotaExceededError');
			setItem(key, value);
		};
		tab.set('1', { reps: 5 });
		expect(changesOf(tab.queue.items())).toEqual([['1', { reps: 5 }]]);
	});

	test('undefined fields say nothing', async () => {
		const server = laptop();
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 5 });
		tab.set('1', { reps: undefined, weightG: 9 });
		await wait(300);
		expect(server.sent[0].body).toMatchObject({ reps: 5, weightG: 9 });
	});
});

describe('what a closed page left', () => {
	test('the next page sends it, once each', async () => {
		const first = browser.open(laptop('fails').fetch);
		first.set('1', { reps: 1 });
		first.set('2', { reps: 2 });
		first.close();
		const server = laptop();
		const second = browser.open(server.fetch);
		expect(changesOf(second.queue.items())).toEqual([
			['1', { reps: 1 }],
			['2', { reps: 2 }]
		]);
		await wait(1000);
		expect(server.short().map(([id]) => id)).toEqual(['1', '2']);
		expect(browser.keys()).toEqual([]);
	});

	test('an unreadable item is put aside', async () => {
		browser.data.set(`${PREFIX}0000000000000001-x-0`, '{ "kind":');
		browser.data.set(`${PREFIX}0000000000000002-x-0`, '{ "kind": "sock", "id": "1" }');
		browser.data.set(
			`${PREFIX}0000000000000003-x-0`,
			'{ "kind": "set", "id": "1", "changes": { "reps": 1 }, "at": 5 }'
		);
		const server = laptop();
		browser.open(server.fetch);
		await wait(1000);
		expect(server.short()).toEqual([['1', { reps: 1, at: 5 }]]);
		expect(browser.keys()).toEqual([]);
		expect(browser.data.get(`${REJECTED}0000000000000001-x-0`)).toBe('{ "kind":');
		expect(browser.keys(REJECTED)).toHaveLength(2);
	});

	test('a page that died in the middle of a merge: both are sent, in order', async () => {
		const value = (reps: number) =>
			JSON.stringify({ kind: 'set', id: '1', changes: { reps }, at: reps });
		browser.data.set(`${PREFIX}0000000000000001-b-1`, value(2));
		browser.data.set(`${PREFIX}0000000000000001-z-0`, value(1));
		const server = laptop();
		browser.open(server.fetch);
		await wait(1000);
		expect(server.short().map(([, body]) => body)).toEqual([
			{ reps: 1, at: 1 },
			{ reps: 2, at: 2 }
		]);
	});
});

describe('two tabs', () => {
	test('each item is sent once', async () => {
		const server = laptop();
		const [a, b] = [browser.open(server.fetch), browser.open(server.fetch)];
		a.set('1', { reps: 1 });
		b.set('2', { reps: 2 });
		a.set('3', { reps: 3 });
		await wait(5000);
		expect(server.short().map(([id]) => id)).toEqual(['1', '2', '3']);
		expect([...a.queue.items(), ...b.queue.items()]).toEqual([]);
	});

	test('a merge between the answer and the removal is not lost', async () => {
		const server = laptop();
		const [a, b] = [browser.open(server.fetch), browser.open(server.fetch)];
		a.set('1', { reps: 1 }, 1);
		a.onanswer = () => {
			a.onanswer = () => {};
			b.set('1', { weightG: 9 }, 2);
		};
		await wait(5000);
		expect(server.short().map(([, body]) => body)).toEqual([
			{ reps: 1, at: 1 },
			{ reps: 1, weightG: 9, at: 2 }
		]);
	});

	test('a merge while the request is under way is not lost', async () => {
		const server = laptop();
		server.state.hold = true;
		const [a, b] = [browser.open(server.fetch), browser.open(server.fetch)];
		a.set('1', { reps: 1 }, 1);
		await wait(260);
		b.set('1', { weightG: 9 }, 2);
		server.state.hold = false;
		server.release();
		await wait(5000);
		expect(server.short().map(([, body]) => body)).toEqual([
			{ reps: 1, at: 1 },
			{ reps: 1, weightG: 9, at: 2 }
		]);
		expect(browser.keys()).toEqual([]);
	});

	test('what the other tab sent stays known until told otherwise', async () => {
		const server = laptop();
		const [a, b] = [browser.open(server.fetch), browser.open(laptop('hangs').fetch)];
		a.set('1', { reps: 1 });
		await wait(0);
		const [{ key }] = b.queue.items();
		b.queue.stop();
		await wait(1000);
		expect(b.queue.items()).toEqual([]);
		expect(b.vanished).toBe(1);
		expect(b.queue.sent()).toMatchObject([{ key, id: '1', changes: { reps: 1 } }]);
		expect(a.queue.sent()).toEqual([]);
		expect(a.vanished).toBe(0);
		b.queue.items();
		expect(b.vanished).toBe(1);
		b.queue.forgetSent([key]);
		expect(b.queue.sent()).toEqual([]);
	});

	test('what the other tab merged or saw refused was not sent', async () => {
		const server = laptop('fails', { status: 400, body: { error: 'Nu.' } });
		const [a, b] = [browser.open(server.fetch), browser.open(laptop().fetch)];
		a.set('1', { reps: 1 });
		b.queue.items();
		a.set('1', { reps: 2 });
		expect(changesOf(b.queue.items())).toEqual([['1', { reps: 2 }]]);
		b.queue.stop();
		await wait(3000);
		expect(server.sent).toHaveLength(2);
		expect(b.queue.items()).toEqual([]);
		expect(b.queue.sent()).toEqual([]);
		expect(b.vanished).toBe(0);
	});

	test('a lock nobody gives back is taken after 10 s', async () => {
		browser.locks.jam();
		const server = laptop();
		const tab = browser.open(server.fetch);
		tab.set('1', { reps: 1 });
		await wait(250 + 9999);
		expect(server.sent).toEqual([]);
		await wait(1);
		expect(server.sent).toHaveLength(1);
		expect(browser.locks.stolen).toBe(1);
		tab.set('2', { reps: 1 });
		await wait(300);
		expect(browser.keys()).toEqual([]);
	});

	test('without locks it sends anyway', async () => {
		browser.hasLocks = false;
		const server = laptop();
		browser.open(server.fetch).set('1', { reps: 1 });
		await wait(300);
		expect(server.sent).toHaveLength(1);
	});

	test('no lock is held while waiting for the next try', async () => {
		const [a, b] = [browser.open(laptop('fails').fetch), browser.open(laptop('fails').fetch)];
		a.set('1', { reps: 1 });
		await wait(1000);
		let free = false;
		void browser.locks.request('', {}, () => Promise.resolve((free = true)));
		await wait(0);
		expect(free).toBe(true);
		b.close();
	});
});

test('whatever breaks, every change arrives, and the last value wins', async () => {
	for (let seed = 1; seed <= 250; seed++) {
		const r = random(seed);
		browser = new Browser();
		browser.hasLocks = r.chance(0.9);
		const stored = new Map<string, Record<string, unknown>>();
		const order: string[] = [];
		const wanted = new Map<string, Record<string, unknown>>();
		let trouble = true;
		const fetch = (async (url: string, init: RequestInit) => {
			await new Promise((done) => setTimeout(done, r.int(1, 900)));
			const kind = trouble ? r.int(1, 10) : 10;
			if (kind === 1) throw new TypeError('Failed to fetch');
			if (kind === 2) return Response.json({ error: 'x' }, { status: 503 });
			const id = url.split('/').at(-1)!;
			const { at, ...changes } = JSON.parse(init.body as string) as Record<string, unknown>;
			const entryId = changes.entryId as string | undefined;
			if (!stored.has(id) && entryId && !stored.has(entryId)) {
				return Response.json({ error: 'x', code: 'missing_parent' }, { status: 409 });
			}
			if (!stored.has(id)) order.push(id);
			stored.set(id, { ...stored.get(id), ...changes });
			// The change was stored, but the answer is lost.
			if (kind === 3) throw new TypeError('Failed to fetch');
			return Response.json({ id, ...stored.get(id), updatedAt: at });
		}) as unknown as typeof globalThis.fetch;

		const tabs = [browser.open(fetch), browser.open(fetch)];
		const created: string[] = [];
		for (let step = 0; step < 25; step++) {
			const tab = r.pick(tabs);
			const change = (id: string, fields: Record<string, unknown>) => {
				tab.set(id, fields);
				wanted.set(id, { ...wanted.get(id), ...fields });
			};
			if (created.length === 0 || r.chance(0.3)) {
				const id = `s${step}`;
				if (!wanted.has('E')) {
					tab.entry('E', { exerciseId: 'pushup', createdAt: 1 });
					wanted.set('E', { exerciseId: 'pushup', createdAt: 1 });
				}
				created.push(id);
				change(id, { entryId: 'E', createdAt: step });
			} else {
				change(r.pick(created), { [r.pick(['reps', 'weightG'])]: step + 1 });
			}
			if (r.chance(0.1)) {
				const index = r.int(0, 1);
				tabs[index].close();
				tabs[index] = browser.open(fetch);
			}
			if (r.chance(0.1)) r.pick(tabs).queue.wake();
			await wait(r.pick([0, 0, 100, 400, 3000]));
		}
		trouble = false;
		await wait(120_000);
		expect(Object.fromEntries(stored), `seed ${seed}`).toEqual(Object.fromEntries(wanted));
		expect(order, `seed ${seed}`).toEqual([...wanted.keys()]);
		expect([...browser.data.keys()], `seed ${seed}`).toEqual([]);
		for (const tab of tabs) {
			expect(tab.messages).toEqual([]);
			tab.close();
		}
	}
}, 60_000);
