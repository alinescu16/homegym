import { randomUUID } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { AppState, EntryWithSets, LogPageData } from '../../src/lib/domain/log';
import { expect, test } from './fixtures';
import { box, patch, seedEntry } from './helpers';

test.use({ serverEnv: { DEV_UI: '1' } });
test.setTimeout(60_000);

const JOURNAL = '/dev/ui';
const WRITES = /\/api\/(entries|sets)\//;

async function open(page: Page, path = JOURNAL): Promise<void> {
	await page.goto(path);
	if (path === JOURNAL) await expect(page.getByTestId('log-ready')).toHaveText('true');
}
const tap = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const newEntry = (page: Page) => tap(page, 'Exercițiu nou');
const oneMore = (page: Page) => tap(page, 'Încă o repetare');

/** The reps of each set of each entry on the page. */
async function shown(page: Page): Promise<(number | null)[][]> {
	const text = await page.getByTestId('log-entries').textContent();
	return (JSON.parse(text!) as EntryWithSets[]).map((e) => e.sets.map((s) => s.reps));
}
const expectShown = (page: Page, reps: number[][], timeout = 5000) =>
	expect.poll(() => shown(page), { timeout }).toEqual(reps);

async function stored(url: string): Promise<EntryWithSets | null> {
	return ((await (await fetch(`${url}/api/state`)).json()) as AppState).open;
}
const storedReps = async (url: string) =>
	(await stored(url).catch(() => null))?.sets.map((s) => s.reps) ?? null;

const waiting = (page: Page) => page.getByText('1 set așteaptă conexiunea');
const undo = (page: Page) => page.getByRole('button', { name: 'Anulează' });
const comeBack = (page: Page) =>
	page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/** Holds the matching requests, until let through. */
async function hold(page: Page, url: string | RegExp) {
	const held: Route[] = [];
	let holding = true;
	await page.route(url, (route) => {
		if (holding) held.push(route);
		else return route.continue();
	});
	return {
		count: () => held.length,
		/** With what the server said when it was asked, not what it would say now. */
		answerAsOf: async (body: unknown) => {
			holding = false;
			for (const route of held.splice(0)) await route.fulfill({ json: body });
		}
	};
}

test('without the laptop: shown at once, stored once when it is back', async ({ page, server }) => {
	await open(page);
	await server.stop();
	await newEntry(page);
	await oneMore(page);
	await oneMore(page);
	await expectShown(page, [[3]], 500);
	await expect(waiting(page)).toBeVisible();
	await expect(page.getByTestId('log-waiting')).toHaveText('1');
	const line = page.locator('[data-shell="waiting"]');
	const { y, height } = await box(line);
	// On the phone above the bar of the open entry, on the tablet at the bottom.
	const bar = await box(page.locator('[data-bar]'));
	const bottom = page.viewportSize()!.width < 768 ? bar.y : page.viewportSize()!.height;
	expect(Math.abs(y + height - bottom)).toBeLessThanOrEqual(1);
	expect(
		(await new AxeBuilder({ page }).include('[data-shell="waiting"]').analyze()).violations
	).toEqual([]);

	await server.restart();
	await expect(line).toHaveCount(0, { timeout: 12_000 });
	await expectShown(page, [[3]]);
	const entry = await stored(server.url);
	expect(entry?.sets).toMatchObject([{ reps: 3, stoppedAt: null }]);
});

test('on Azi, without that bar, the line stands above the tabs', async ({ page }) => {
	await open(page);
	await page.route(WRITES, (route) => route.abort());
	await newEntry(page);
	await expect(waiting(page)).toBeVisible();
	await open(page, '/');
	const line = await box(page.locator('[data-shell="waiting"]'));
	const tabs = await box(page.locator('[data-shell="tabs"]'));
	const bottom = page.viewportSize()!.width < 768 ? tabs.y : page.viewportSize()!.height;
	expect(Math.abs(line.y + line.height - bottom)).toBeLessThanOrEqual(1);
});

test('"Încearcă acum" doesn\'t wait for the next turn', async ({ page }) => {
	await open(page);
	await page.route(WRITES, (route) => route.abort());
	await newEntry(page);
	await expect(waiting(page)).toBeVisible();
	// The third failure is followed by 10 s of waiting.
	await page.waitForTimeout(7500);
	await page.unroute(WRITES);
	await tap(page, 'Încearcă acum');
	await expect(waiting(page)).toHaveCount(0, { timeout: 2000 });
});

test('a reload while something waits', async ({ page, server }) => {
	await open(page);
	await page.route(WRITES, (route) => route.abort());
	await newEntry(page);
	await oneMore(page);
	await expect(waiting(page)).toBeVisible();
	await page.reload();
	await expect(page.getByTestId('log-ready')).toHaveText('true');
	await expectShown(page, [[2]]);
	expect(await stored(server.url)).toBeNull();
	await page.unroute(WRITES);
	await expect.poll(() => storedReps(server.url), { timeout: 10_000 }).toEqual([2]);
	await expect(page.getByTestId('log-waiting')).toHaveText('0');
	await expectShown(page, [[2]]);
});

test('a page closed right after the tap', async ({ page, context, server }) => {
	await open(page);
	const button = page.getByRole('button', { name: 'Exercițiu nou' });
	await button.evaluate((element: HTMLButtonElement) => {
		element.click();
		window.close();
		location.href = 'about:blank';
	});
	await page.close();
	const next = await context.newPage();
	await open(next, '/');
	await expect.poll(() => storedReps(server.url)).toEqual([1]);
});

test('two devices: a change on one shows on the other', async ({ page, browser, server }) => {
	const other = await browser.newContext({ baseURL: server.url });
	const second = await other.newPage();
	await open(page);
	await open(second);
	await newEntry(page);
	await expectShown(second, [[1]], 3000);
	await oneMore(second);
	await expectShown(page, [[2]], 3000);
	await other.close();
});

test('two pages opened with a full queue send each change once', async ({
	page,
	context,
	server
}) => {
	await open(page);
	await context.route(WRITES, (route) => route.abort());
	await newEntry(page);
	await expect(waiting(page)).toBeVisible();
	await page.goto('about:blank');
	await context.unroute(WRITES);
	const sent: string[] = [];
	context.on('request', (request) => {
		if (WRITES.test(request.url())) sent.push(request.url());
	});
	const second = await context.newPage();
	await Promise.all([open(page), open(second)]);
	await expect.poll(() => storedReps(server.url)).toEqual([1]);
	await page.waitForTimeout(1000);
	expect(sent).toHaveLength(2);
	expect(new Set(sent).size).toBe(2);
});

test('an answer newer than the data being read stays', async ({ page, server }) => {
	await open(page);
	await newEntry(page);
	await expect.poll(() => storedReps(server.url)).toEqual([1]);
	await page.waitForLoadState('networkidle').catch(() => {});
	const old = (await (await fetch(`${server.url}/api/state`)).json()) as AppState;
	const reads = await hold(page, '**/api/state');
	await comeBack(page);
	await expect.poll(reads.count).toBe(1);
	await oneMore(page);
	await expect.poll(() => storedReps(server.url)).toEqual([2]);
	await expect(page.getByTestId('log-waiting')).toHaveText('0');
	// The `changed` of that write came during the read: exactly one more follows.
	let more = 0;
	page.on('request', (request) => {
		if (request.url().endsWith('/api/state')) more += 1;
	});
	await reads.answerAsOf(old);
	await expectShown(page, [[2]], 100);
	await page.waitForTimeout(1500);
	expect(more).toBe(1);
	expect(await shown(page)).toEqual([[2]]);
});

test('answers stay while the data can not be read', async ({ page, server }) => {
	await open(page);
	await page.route('**/api/state', (route) => route.abort());
	await newEntry(page);
	await oneMore(page);
	await expect.poll(() => storedReps(server.url)).toEqual([2]);
	await page.waitForTimeout(1500);
	expect(await shown(page)).toEqual([[2]]);
	await expect(page.getByRole('heading', { level: 1, name: 'Componente' })).toBeVisible();
	await page.unroute('**/api/state');
	await comeBack(page);
	await page.waitForTimeout(1000);
	expect(await shown(page)).toEqual([[2]]);
});

test('a new entry stays on the page while its first set is on the way', async ({
	page,
	server
}) => {
	await open(page);
	let letThrough = () => {};
	const held = new Promise<void>((done) => (letThrough = done));
	await page.route(/\/api\/sets\//, async (route) => {
		await held;
		await route.continue();
	});
	const read = page.waitForResponse(/\/api\/state/);
	await newEntry(page);
	// The entry has arrived, and what the laptop calls open needs a set.
	await read;
	await page.waitForTimeout(500);
	expect(await stored(server.url)).toBeNull();
	expect(await shown(page)).toEqual([[1]]);
	await expect(page.locator('[data-bar]')).toBeVisible();
	letThrough();
	await expect.poll(() => storedReps(server.url)).toEqual([1]);
	await page.waitForTimeout(500);
	expect(await shown(page)).toEqual([[1]]);
});

test('two tabs of one phone', async ({ page, context }) => {
	const second = await context.newPage();
	await open(page);
	await open(second);
	await second.route('**/api/state', (route) => route.abort());
	await newEntry(page);
	await expect(page.getByTestId('log-waiting')).toHaveText('0');
	await expectShown(second, [[1]]);
	await expect(second.getByTestId('log-waiting')).toHaveText('0');
	await second.waitForTimeout(1500);
	expect(await shown(second)).toEqual([[1]]);
	await second.unroute('**/api/state');
	await comeBack(second);
	await second.waitForTimeout(1000);
	expect(await shown(second)).toEqual([[1]]);
});

test.describe('deleting', () => {
	async function withSet(page: Page, url: string) {
		await open(page);
		await newEntry(page);
		await expect.poll(() => storedReps(url)).toEqual([1]);
		await expect(page.getByTestId('log-waiting')).toHaveText('0');
		const writes: string[] = [];
		page.on('request', (request) => {
			if (WRITES.test(request.url())) writes.push(request.url());
		});
		await tap(page, 'Șterge setul');
		await expect(undo(page)).toBeVisible();
		await expect.poll(async () => (await shown(page)).flat()).toEqual([]);
		return writes;
	}

	test('can be undone for 8 s, and nothing was sent', async ({ page, server }) => {
		const writes = await withSet(page, server.url);
		await page.waitForTimeout(5000);
		expect(await storedReps(server.url)).toEqual([1]);
		await undo(page).click();
		await expectShown(page, [[1]]);
		await page.waitForTimeout(4500);
		expect(writes).toEqual([]);
		expect(await storedReps(server.url)).toEqual([1]);
	});

	test('happens after 8 s', async ({ page, server }) => {
		await withSet(page, server.url);
		await expect.poll(() => storedReps(server.url), { timeout: 12_000 }).toBeNull();
		expect((await shown(page)).flat()).toEqual([]);
	});

	test('waits for as long as the toast is held', async ({ page, server }) => {
		await withSet(page, server.url);
		await undo(page).hover();
		// Long past the 8 s and the turn that finishes what was left behind.
		await page.waitForTimeout(17_000);
		expect(await storedReps(server.url)).toEqual([1]);
		await undo(page).click();
		await expectShown(page, [[1]]);
		await page.waitForTimeout(1000);
		expect(await storedReps(server.url)).toEqual([1]);
	});

	test('happens at a reload, without a toast', async ({ page, server }) => {
		await withSet(page, server.url);
		await page.waitForTimeout(3000);
		await page.reload();
		await expect.poll(() => storedReps(server.url), { timeout: 3000 }).toBeNull();
		await expect(undo(page)).toHaveCount(0);
		await expect.poll(async () => (await shown(page)).flat()).toEqual([]);
	});

	test('is not hurried by another page', async ({ page, context, server }) => {
		await withSet(page, server.url);
		await page.waitForTimeout(2500);
		const second = await context.newPage();
		await open(second);
		expect((await shown(second)).flat()).toEqual([]);
		await second.waitForTimeout(500);
		await second.close({ runBeforeUnload: true });
		await page.waitForTimeout(500);
		await undo(page).click();
		await expectShown(page, [[1]]);
		await page.waitForTimeout(1000);
		expect(await storedReps(server.url)).toEqual([1]);
	});

	test('is finished by any page when its own is gone', async ({ page, server }) => {
		const at = Date.now();
		const { setIds } = await seedEntry(server.url, {
			exerciseId: 'pushup',
			startedAt: at,
			sets: [{ startedAt: at, reps: 7 }]
		});
		await open(page);
		await expectShown(page, [[7]]);
		const leave = (until: number) =>
			page.evaluate(
				([id, end]) =>
					localStorage.setItem(`homegym.delete.${id}`, JSON.stringify({ kind: 'set', until: end })),
				[setIds[0], until] as const
			);
		await leave(Date.now() - 2500);
		await page.reload();
		await expect.poll(() => storedReps(server.url), { timeout: 3000 }).toBeNull();
	});
});

test.describe('the laptop goes away while the app is open', () => {
	const title = (page: Page) => page.getByRole('heading', { level: 1 });
	const tab = (page: Page, name: string) =>
		page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name });

	async function expectOffline(page: Page, timeout: number) {
		await expect(title(page)).toHaveText('Aplicația nu răspunde', { timeout });
		await expect(page.getByText('Seturile tale sunt păstrate pe acest dispozitiv.')).toBeVisible();
		for (const name of ['Azi', 'Exerciții', 'Setări']) await expect(tab(page, name)).toBeVisible();
	}

	test('the page stays, and a link says what is wrong', async ({ page, server }) => {
		await page.goto('/exercitii', { waitUntil: 'load' });
		await expect(title(page)).toHaveText('Exerciții');
		await page.waitForTimeout(500);
		await server.stop();
		await comeBack(page);
		await page.waitForTimeout(1500);
		await expect(page).toHaveURL('/exercitii');
		await expect(title(page)).toHaveText('Exerciții');

		await page.getByRole('main').getByRole('link').first().click();
		await expectOffline(page, 5000);
		const address = page.url();
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await tap(page, 'Încearcă din nou');
		await page.waitForTimeout(1000);
		await expectOffline(page, 100);
		await server.restart();
		await expect(title(page)).not.toHaveText('Aplicația nu răspunde', { timeout: 15_000 });
		await expect(page).toHaveURL(address);
	});

	test('the same when it hangs', async ({ page, server }) => {
		test.skip(process.platform === 'win32', 'no SIGSTOP there');
		await page.goto('/', { waitUntil: 'load' });
		await page.waitForTimeout(500);
		server.signal('SIGSTOP');
		try {
			await tab(page, 'Exerciții').click();
			await expectOffline(page, 10_000);
		} finally {
			server.signal('SIGCONT');
		}
		await tap(page, 'Încearcă din nou').catch(() => {});
		await expect(title(page)).toHaveText('Exerciții', { timeout: 15_000 });
	});
});

test('pages are never kept by the browser', async ({ server }) => {
	for (const path of ['/', '/exercitii', '/nu-exista']) {
		expect((await fetch(server.url + path)).headers.get('cache-control'), path).toBe('no-store');
	}
});

test('an old change from another device does not disturb this one', async ({ page, server }) => {
	await open(page);
	await newEntry(page);
	await expect.poll(() => storedReps(server.url)).toEqual([1]);
	const id = randomUUID();
	const from = Date.now() - 60 * 60_000;
	await patch(server.url, `/api/entries/${id}`, {
		exerciseId: 'plank',
		exerciseName: 'Plank',
		logType: 'time',
		load: 'none',
		barCounted: true,
		startedAt: from,
		createdAt: from,
		at: from
	});
	await patch(server.url, `/api/sets/${randomUUID()}`, {
		entryId: id,
		startedAt: from,
		stoppedAt: from + 40_000,
		durationMs: 40_000,
		createdAt: from,
		at: from + 40_000
	});
	await page.waitForTimeout(1000);
	expect(await shown(page)).toEqual([[1]]);
	const old = (await (await fetch(`${server.url}/api/log/${id}`)).json()) as LogPageData;
	expect(old.entry?.finishedAt).toBe(from + 40_000);
});
