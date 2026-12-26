import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { AppState, EntryWithSets } from '../../src/lib/domain/log';
import { expect, test } from './fixtures';
import {
	box,
	expectAccessible,
	expectNoSidewaysScroll,
	patch,
	pick,
	readLog,
	seedEntry
} from './helpers';

test.setTimeout(60_000);

const MIN = 60_000;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function tap(page: Page, name: string): Promise<void> {
	// The main button doesn't listen for 700 ms after it has changed.
	if (name === 'Start' || name === 'Stop') await page.waitForTimeout(750);
	await button(page, name).tap();
}
async function finish(page: Page): Promise<void> {
	await tap(page, 'Gata exercițiul');
	await tap(page, 'Gata');
	await expect(page).toHaveURL('/');
}
const timer = (page: Page, name: 'Set' | 'Pauză' | 'Pauză gata') =>
	page.getByRole('timer', { name });
const rows = (page: Page) => page.getByRole('list', { name: 'Seturi' }).getByRole('listitem');
const wheel = (page: Page, name: string) => page.getByRole('listbox', { name, exact: true });
const chosen = (page: Page, name: string) =>
	wheel(page, name).getByRole('option', { selected: true });
const heading = (page: Page) => page.getByRole('heading', { level: 2 }).first();
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

/** Opens the page of a new entry; the clock of the page can then be moved. */
async function openNew(page: Page, exercise: string, id: string = randomUUID()): Promise<string> {
	await page.clock.install();
	await page.goto(`/log/${id}?exercise=${exercise}`, { waitUntil: 'networkidle' });
	return id;
}

const storedSets = async (url: string, id: string) => (await readLog(url, id))?.sets ?? [];

test('opening the page stores nothing', async ({ page, server }) => {
	const id = await openNew(page, 'deadlift');
	await expect(heading(page)).toHaveText('Setul 1');
	await expect(timer(page, 'Set')).toContainText('0:00');
	await expect(button(page, 'Gata exercițiul')).toHaveCount(0);
	await expect(page.getByRole('navigation')).toHaveCount(0);
	await page.getByRole('link', { name: 'Înapoi' }).tap();
	await expect(page).toHaveURL('/');
	await page.waitForTimeout(500);
	expect(await readLog(server.url, id)).toBeNull();
	expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test('a set, its rest and the next set', async ({ page, server }) => {
	const id = await openNew(page, 'deadlift');
	await expect(wheel(page, 'Greutate')).toBeVisible();
	await expect(page.getByRole('listbox')).toHaveCount(1);
	await pick(page, 'Greutate', '20 kg');
	await expect(page.getByText('Pe fiecare parte: 2,5 kg')).toBeVisible();
	const start = await box(button(page, 'Start'));

	await tap(page, 'Start');
	await expect(button(page, 'Stop')).toBeVisible();
	await expect(button(page, 'Renunță la set')).toBeVisible();
	await page.clock.fastForward(35_000);
	await expect(timer(page, 'Set')).toContainText('0:35');
	// The button stays under the thumb.
	const stop = await box(button(page, 'Stop'));
	expect(Math.abs(stop.y - start.y)).toBeLessThan(1);
	expect(stop.height).toBeCloseTo(start.height, 1);

	const clock = await box(page.getByRole('timer'));
	await tap(page, 'Stop');
	await expect(timer(page, 'Pauză')).toContainText('din 2:00');
	expect((await box(page.getByRole('timer'))).y).toBe(clock.y);
	// The clock also runs on its own, by a second or two on a slow computer.
	await expect(rows(page)).toHaveText([/^1\.\s*5 repetări · 20 kg · 0:3[5-7]\s*$/]);
	await expect(chosen(page, 'Repetări la setul 1')).toHaveText('5');
	await expect(chosen(page, 'Greutate pentru setul 2')).toHaveText('20 kg');
	await expect(heading(page)).toHaveText('Setul 2');

	await page.evaluate(() => {
		const said: string[] = [];
		Object.assign(window, { said });
		new MutationObserver(() => {
			const text = [...document.querySelectorAll('[role=status]')]
				.map((e) => e.textContent.trim())
				.join('');
			if (text && text !== said.at(-1)) said.push(text);
			if (!text) said.push('');
		}).observe(document.body, { subtree: true, childList: true, characterData: true });
	});
	await pick(page, 'Repetări la setul 1', '8');
	await expect(rows(page)).toHaveText([/8 repetări/]);
	await expect
		.poll(async () => (await storedSets(server.url, id)).map((s) => s.reps), { timeout: 3000 })
		.toEqual([8]);
	await expect(status(page, 'Salvat')).toHaveCount(1);
	await expect(status(page, 'Salvat')).toHaveCount(0);
	const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
	expect(said.filter((text) => text === 'Salvat')).toHaveLength(1);

	await tap(page, 'Start');
	await expect(rows(page)).toHaveText([/8 repetări · 20 kg · 0:3[5-7] · pauză 0:\d\d\s*$/]);
	await expect(page.getByRole('listbox')).toHaveCount(1);
	await expect(timer(page, 'Set')).toBeVisible();
});

test('the weight belongs to the set that runs, else to the next one', async ({ page, server }) => {
	const id = await openNew(page, 'deadlift');
	await pick(page, 'Greutate', '20 kg');
	await tap(page, 'Start');
	await page.clock.fastForward(20_000);
	await tap(page, 'Stop');
	await pick(page, 'Greutate pentru setul 2', '25 kg');
	await expect(rows(page)).toHaveText([/5 repetări · 20 kg/]);
	// New data from the laptop doesn't take back what was chosen.
	await patch(server.url, '/api/settings', { restSound: false });
	await page.waitForTimeout(800);
	await expect(chosen(page, 'Greutate pentru setul 2')).toHaveText('25 kg');
	await tap(page, 'Start');
	const weights = async () => (await storedSets(server.url, id)).map((s) => s.weightG);
	await expect.poll(weights).toEqual([20_000, 25_000]);
	await expect(chosen(page, 'Greutate')).toHaveText('25 kg');
	await pick(page, 'Greutate', '30 kg');
	await expect.poll(weights).toEqual([20_000, 30_000]);
	await page.clock.fastForward(20_000);
	await tap(page, 'Stop');
	await expect(rows(page)).toHaveText([/30 kg/, /20 kg/]);
	await expect(chosen(page, 'Greutate pentru setul 3')).toHaveText('30 kg');
});

test('a double tap does one thing', async ({ page, server }) => {
	const id = await openNew(page, 'pushup');
	const twice = async (name: string) => {
		const { x, y, width, height } = await box(button(page, name));
		await page.waitForTimeout(750);
		await page.touchscreen.tap(x + width / 2, y + height / 2);
		await page.waitForTimeout(120);
		await page.touchscreen.tap(x + width / 2, y + height / 2);
	};
	await twice('Start');
	await page.waitForTimeout(1000);
	await expect(button(page, 'Stop')).toBeVisible();
	await twice('Stop');
	await page.waitForTimeout(1000);
	await expect(timer(page, 'Pauză')).toBeVisible();
	await expect(rows(page)).toHaveCount(1);
	await expect.poll(async () => (await storedSets(server.url, id)).length).toBe(1);
});

test('"to failure" is one tap', async ({ page, server }) => {
	// Not `openNew`: under a clock that was moved the drawer stays outside the window.
	const id = randomUUID();
	await page.goto(`/log/${id}?exercise=pushup`, { waitUntil: 'networkidle' });
	await tap(page, 'Start');
	await tap(page, 'Stop');
	await tap(page, 'to failure');
	await expect(rows(page)).toHaveText([/^1\.\s*to failure · /]);
	await expect(page.getByRole('listbox')).toHaveCount(1);
	const sheet = page.getByRole('dialog', { name: 'Câte ai reușit?' });
	const howMany = async (reps: string) => {
		await page.getByRole('button', { name: /^Câte ai reușit\?/ }).tap();
		await pick(page, 'Repetări reușite', reps, sheet);
		await sheet.getByRole('button', { name: 'Gata' }).tap();
		await expect(sheet).toBeHidden();
	};
	await howMany('15');
	await expect(page.getByRole('button', { name: 'Câte ai reușit? 15' })).toBeVisible();
	await expect(rows(page)).toHaveText([/to failure \(15\)/]);
	await expect
		.poll(() => storedSets(server.url, id))
		.toMatchObject([{ reps: 15, toFailure: true }]);
	await howMany('—');
	await expect(rows(page)).toHaveText([/to failure · /]);
	await tap(page, 'Start');
	await tap(page, 'Stop');
	await expect(chosen(page, 'Repetări la setul 2')).toHaveText('to failure');
	await expect(rows(page)).toHaveText([/to failure · /, /to failure · /]);
});

test.describe('nothing covers a control', () => {
	/** Every control of the page, but those of the toast. */
	const controls = (page: Page) =>
		page.locator('main :is(a, button, [role=listbox]):visible, [data-shell=actions] button');

	/** Four sets done, the last one "to failure", and a rest that goes on. */
	async function fourSets(page: Page, url: string): Promise<string> {
		const from = Date.now() - 5 * MIN;
		const { id } = await seedEntry(url, {
			exerciseId: 'bench',
			logType: 'weight_reps',
			load: 'barbell',
			startedAt: from,
			sets: [0, 1, 2, 3].map((n) => {
				const startedAt = from + n * MIN;
				return { startedAt, stoppedAt: startedAt + 30_000, reps: 8, weightG: 60_000 };
			})
		});
		await page.goto(`/log/${id}`, { waitUntil: 'networkidle' });
		return id;
	}

	test('after "to failure" the set just done stays in sight', async ({ page, server }) => {
		await fourSets(page, server.url);
		await button(page, 'to failure').tap();
		await expect(page.getByRole('listbox')).toHaveCount(2);
		await expect(rows(page).first()).toHaveText(/^4\.\s*to failure/);
		const bar = await box(page.locator('[data-shell=actions]'));
		for (const shown of [rows(page).first(), status(page, 'Salvat')]) {
			const { y, height } = await box(shown);
			expect(y + height).toBeLessThanOrEqual(bar.y);
		}
	});

	test('neither a toast nor the line about the laptop', async ({ page, server }) => {
		await fourSets(page, server.url);
		await button(page, 'to failure').tap();
		await server.stop();
		await tap(page, 'Start');
		await tap(page, 'Renunță la set');
		const toast = page.locator('[data-slot=toast]');
		const line = page.getByText('așteaptă conexiunea');
		await expect(toast).toBeVisible();
		await expect(line).toBeVisible();
		await page.waitForTimeout(400);
		const [over, bar] = [await box(toast), await box(page.locator('[data-shell=actions]'))];
		for (const control of await controls(page).all()) {
			const { x, y, width, height } = await box(control);
			const apart =
				y >= over.y + over.height ||
				y + height <= over.y ||
				x >= over.x + over.width ||
				x + width <= over.x;
			expect(apart, (await control.textContent()) ?? '').toBe(true);
		}
		const last = await box(line);
		expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
		expect((await box(rows(page).first())).y).toBeGreaterThanOrEqual(last.y + last.height);

		await rows(page).first().getByRole('button').tap();
		const sheet = page.getByRole('dialog', { name: 'Setul 4' });
		await expect(sheet).toBeVisible();
		await page.waitForTimeout(400);
		const [beside, open] = [await box(toast), await box(sheet)];
		expect(beside.y + beside.height <= open.y || beside.x + beside.width <= open.x).toBe(true);
	});
});

test('the first weight of a dumbbell has plates; an empty bar is still a choice', async ({
	page,
	server
}) => {
	const id = await openNew(page, 'dbbench');
	await expect(chosen(page, 'Greutate')).toContainText('5 kg');
	await expect(wheel(page, 'Greutate').getByRole('option', { name: /^0 kg/ })).toHaveCount(1);
	await tap(page, 'Start');
	await tap(page, 'Stop');
	await expect.poll(async () => (await storedSets(server.url, id))[0]?.weightG).toBe(5000);
});

test.describe('the end of the rest', () => {
	const vibrations = (page: Page) =>
		page.evaluate(() => (window as unknown as { long: number }).long);

	async function rest15(page: Page, url: string): Promise<void> {
		await patch(url, '/api/exercises/pushup/prefs', { restS: 15 });
		await page.addInitScript(() => {
			const counter = Object.assign(window as unknown as { long: number }, { long: 0 });
			Object.defineProperty(navigator, 'vibrate', {
				value: (pattern: number | number[]) => {
					if (Array.isArray(pattern)) counter.long += 1;
					return true;
				}
			});
		});
		await openNew(page, 'pushup');
		await tap(page, 'Start');
		await page.clock.fastForward(20_000);
		await tap(page, 'Stop');
		await expect(timer(page, 'Pauză')).toContainText('din 0:15');
	}

	test('is said once, and the clock goes on', async ({ page, server }) => {
		await rest15(page, server.url);
		await page.clock.runFor(16_000);
		await expect(status(page, 'Pauză gata')).toHaveCount(1);
		await expect(timer(page, 'Pauză gata')).toContainText('din 0:15');
		expect(await vibrations(page)).toBe(1);
		await page.clock.runFor(5000);
		await expect(timer(page, 'Pauză')).toContainText(/0:2\d/);
		expect(await vibrations(page)).toBe(1);
		await page.reload({ waitUntil: 'networkidle' });
		await page.waitForTimeout(1000);
		await expect(timer(page, 'Pauză')).toBeVisible();
		await expect(status(page, 'Pauză gata')).toHaveCount(0);
		expect(await vibrations(page)).toBe(0);
	});

	test('is not said once skipped', async ({ page, server }) => {
		await rest15(page, server.url);
		await tap(page, 'Sari peste pauză');
		await expect(timer(page, 'Set')).toContainText('0:00');
		await expect(button(page, 'Start')).toBeVisible();
		await page.clock.runFor(20_000);
		await expect(status(page, 'Pauză gata')).toHaveCount(0);
		expect(await vibrations(page)).toBe(0);
	});
});

test('a set given up can come back', async ({ page }) => {
	await openNew(page, 'pushup');
	await tap(page, 'Start');
	await page.clock.fastForward(20_000);
	await tap(page, 'Renunță la set');
	await expect(heading(page)).toHaveText('Setul 1');
	await expect(button(page, 'Start')).toBeVisible();
	await expect(rows(page)).toHaveCount(0);
	await tap(page, 'Anulează');
	await expect(timer(page, 'Set')).toContainText(/0:2\d/);
	await expect(button(page, 'Stop')).toBeVisible();
});

test('opens with the next weight and the reps proposed for it', async ({ page, server }) => {
	const startedAt = Date.now() - 3 * 24 * 60 * MIN;
	const sets = [0, 1, 2].map((n) => {
		const from = startedAt + n * 2 * MIN;
		return { startedAt: from, stoppedAt: from + 40_000, reps: 10, weightG: 40_000 };
	});
	await seedEntry(server.url, { exerciseId: 'deadlift', startedAt, sets, finished: true });
	await openNew(page, 'deadlift');
	const weekday = new Intl.DateTimeFormat('ro', {
		weekday: 'long',
		timeZone: 'Europe/Bucharest'
	}).format(startedAt);
	await expect(page.getByText(new RegExp(`^${weekday}: 3 × 10 cu 40 kg$`, 'i'))).toBeVisible();
	await expect(page.getByText(/^Propunere: 45 kg × 5\./)).toBeVisible();
	await expect(chosen(page, 'Greutate')).toHaveText('45 kg');
	await tap(page, 'Start');
	await page.clock.fastForward(20_000);
	await tap(page, 'Stop');
	await expect(chosen(page, 'Repetări la setul 1')).toHaveText(/^5\s*$/);
});

test.describe('each type has its own wheels', () => {
	async function oneSet(page: Page, ms: number): Promise<void> {
		await tap(page, 'Start');
		await page.clock.fastForward(ms);
		await tap(page, 'Stop');
	}

	test('time', async ({ page }) => {
		await openNew(page, 'plank');
		await expect(page.getByRole('listbox')).toHaveCount(0);
		await oneSet(page, 30_000);
		await expect(page.getByRole('listbox')).toHaveCount(0);
		await expect(rows(page)).toHaveText([/^1\.\s*3\d s\s*$/]);
	});

	test('time with a weight', async ({ page }) => {
		await openNew(page, 'suitcase');
		await expect(wheel(page, 'Greutate')).toBeVisible();
		await oneSet(page, 30_000);
		await expect(page.getByRole('listbox')).toHaveCount(1);
		await expect(rows(page)).toHaveText([/^1\.\s*3\d s · [\d,]+ kg/]);
	});

	test('a walk', async ({ page }) => {
		await openNew(page, 'walk');
		await expect(page.getByRole('radio', { name: 'Ușor' })).toBeChecked();
		await oneSet(page, 2 * MIN);
		await expect(rows(page)).toHaveText([/2:0\d min · ușor/]);
		await page.getByRole('radio', { name: 'Vioi' }).tap();
		await expect(rows(page)).toHaveText([/2:0\d min · vioi/]);
	});
});

test('the name opens how it is done; finishing leads to Azi', async ({ page, server }) => {
	const id = await openNew(page, 'pushup');
	await page.getByRole('heading', { level: 1 }).getByRole('button').tap();
	const sheet = page.getByRole('dialog', { name: 'Push-up' });
	await expect(sheet.locator('ol > li').first()).toBeVisible();
	await sheet.getByRole('button', { name: 'Închide' }).tap();
	await expect(sheet).toBeHidden();
	await tap(page, 'Start');
	await page.clock.fastForward(20_000);
	await finish(page);
	await expect.poll(async () => (await readLog(server.url, id))?.finishedAt ?? null).not.toBeNull();
	const entry = (await readLog(server.url, id))!;
	expect(entry.sets).toMatchObject([{ reps: 5 }]);
	expect(entry.sets[0].durationMs).toBeGreaterThanOrEqual(20_000);
});

test('without the laptop everything goes on', async ({ page, server }) => {
	const id = await openNew(page, 'pushup');
	const set = async (ms: number) => {
		await tap(page, 'Start');
		await page.clock.fastForward(ms);
		await tap(page, 'Stop');
		await expect(timer(page, 'Pauză')).toBeVisible();
	};
	await set(20_000);
	await expect.poll(async () => (await storedSets(server.url, id)).length).toBe(1);
	await server.stop();
	await set(25_000);
	await set(30_000);
	await pick(page, 'Repetări la setul 3', '7');
	await expect(rows(page)).toHaveText([/7 repetări/, /5 repetări/, /5 repetări/]);
	await expect(page.getByText('seturi așteaptă conexiunea')).toBeVisible();
	await server.restart();
	await page.reload({ waitUntil: 'networkidle' });
	await expect
		.poll(async () => (await storedSets(server.url, id)).map((s) => s.reps), { timeout: 12_000 })
		.toEqual([5, 5, 7]);
	const seconds = (await storedSets(server.url, id)).map((s) => Math.floor(s.durationMs! / 1000));
	for (const [index, least] of [20, 25, 30].entries()) {
		expect(seconds[index]).toBeGreaterThanOrEqual(least);
		expect(seconds[index]).toBeLessThan(least + 4);
	}
	await expect(rows(page)).toHaveCount(3);
});

test('the sets stay when only the data of the page can not be read', async ({ page, server }) => {
	const from = Date.now() - 2 * MIN;
	const { id } = await seedEntry(server.url, {
		exerciseId: 'pushup',
		startedAt: from,
		sets: [
			{ startedAt: from, stoppedAt: from + 20_000, reps: 5 },
			{ startedAt: from + MIN, stoppedAt: from + 80_000, reps: 6 }
		]
	});
	await page.goto(`/log/${id}`, { waitUntil: 'networkidle' });
	await expect(rows(page)).toHaveCount(2);
	let failed = 0;
	await page.route('**/api/log/**', (route) => {
		failed += 1;
		return route.abort();
	});
	await patch(server.url, '/api/settings', { restSound: false });
	await expect.poll(() => failed).toBeGreaterThan(0);
	await page.waitForTimeout(500);
	await expect(rows(page)).toHaveText([/6 repetări/, /5 repetări/]);
});

test('a set begun after one from a fast clock keeps running', async ({ page, server }) => {
	const startedAt = Date.now() + 2 * MIN;
	await seedEntry(server.url, {
		exerciseId: 'plank',
		logType: 'time',
		startedAt,
		sets: [{ startedAt, stoppedAt: startedAt + 30_000 }]
	});
	const id = randomUUID();
	await page.goto(`/log/${id}?exercise=pushup`, { waitUntil: 'networkidle' });
	await tap(page, 'Start');
	await expect.poll(async () => (await storedSets(server.url, id)).length).toBe(1);
	await page.waitForTimeout(500);
	await expect(button(page, 'Stop')).toBeVisible();
	expect(await storedSets(server.url, id)).toMatchObject([{ stoppedAt: null }]);
	await tap(page, 'Stop');
	await expect(rows(page)).toHaveText([/repetări · 0:00/]);
});

test('two devices share the running set', async ({ page, browser, server }) => {
	const id = randomUUID();
	const other = await browser.newContext({ baseURL: server.url, hasTouch: true });
	const second = await other.newPage();
	for (const each of [page, second]) {
		await each.goto(`/log/${id}?exercise=pushup`, { waitUntil: 'networkidle' });
	}
	await tap(page, 'Start');
	await expect(button(second, 'Stop')).toBeVisible({ timeout: 3000 });
	await tap(second, 'Stop');
	await expect(timer(page, 'Pauză')).toBeVisible({ timeout: 3000 });
	await other.close();
});

test.describe('an entry that ended by itself', () => {
	/** Its last set ended 9 min 50 s ago; 15 s later it is over. */
	async function openEnding(page: Page, url: string): Promise<string> {
		const stoppedAt = Date.now() - 590_000;
		const { id } = await seedEntry(url, {
			exerciseId: 'pushup',
			startedAt: stoppedAt - 20_000,
			sets: [{ startedAt: stoppedAt - 20_000, stoppedAt, reps: 9 }]
		});
		await page.clock.install();
		await page.goto(`/log/${id}?exercise=pushup`, { waitUntil: 'networkidle' });
		await expect(timer(page, 'Pauză')).toBeVisible();
		await page.clock.fastForward(15_000);
		await expect(page.getByText(/Exercițiul s-a încheiat la \d\d:\d\d/)).toBeVisible();
		return id;
	}

	for (const away of [false, true]) {
		test(`Start begins another${away ? ', also without the laptop' : ''}`, async ({
			page,
			server
		}) => {
			const id = await openEnding(page, server.url);
			if (away) await server.stop();
			await expect(heading(page)).toHaveText('Setul 1');
			await tap(page, 'Start');
			await expect(page).not.toHaveURL(new RegExp(id));
			await expect(page).toHaveURL(/exercise=pushup$/);
			await expect(button(page, 'Stop')).toBeVisible();
			await expect(heading(page)).toHaveText('Setul 1');
			await expect(page.getByText(/^Azi: 1 × 9$|^Ieri: 1 × 9$/)).toBeVisible();
			const next = /log\/([^?]+)/.exec(page.url())![1];
			if (away) await server.restart();
			await expect
				.poll(async () => (await storedSets(server.url, next)).length, { timeout: 15_000 })
				.toBe(1);
			expect(await readLog(server.url, id)).toMatchObject({
				finishedAt: expect.any(Number),
				sets: [{ reps: 9 }]
			});
		});
	}

	test('Start tapped twice while the laptop hangs', async ({ page, server }) => {
		test.skip(process.platform === 'win32', 'no SIGSTOP there');
		const id = await openEnding(page, server.url);
		const { x, y, width, height } = await box(button(page, 'Start'));
		await page.waitForTimeout(750);
		const press = () => page.touchscreen.tap(x + width / 2, y + height / 2);
		const queued = () =>
			page.evaluate(() =>
				Object.keys(localStorage)
					.filter((key) => key.startsWith('homegym.queue.'))
					.map((key) => JSON.parse(localStorage.getItem(key)!) as { kind: string })
					.map(({ kind }) => kind)
					.sort()
			);
		server.signal('SIGSTOP');
		try {
			const from = Date.now();
			await press();
			expect(await queued()).toEqual(['entry', 'set']);
			// It counts already, whatever the address says.
			await expect(timer(page, 'Set')).toContainText(/0:0[1-9]/);
			await page.waitForTimeout(Math.max(0, 1000 - (Date.now() - from)));
			await press();
			await expect(page).not.toHaveURL(new RegExp(id), { timeout: 20_000 });
			await expect(button(page, 'Stop')).toBeVisible();
			expect(await queued()).toEqual(['entry', 'set']);
			const shown = /(\d+):(\d\d)/.exec((await timer(page, 'Set').textContent())!)!;
			const seconds = Number(shown[1]) * 60 + Number(shown[2]);
			expect(Math.abs(seconds - (Date.now() - from) / 1000)).toBeLessThan(2);
		} finally {
			server.signal('SIGCONT');
		}
		const next = /log\/([^?]+)/.exec(page.url())![1];
		await expect
			.poll(async () => (await storedSets(server.url, next)).length, { timeout: 40_000 })
			.toBe(1);
		const state = (await (await fetch(`${server.url}/api/state`)).json()) as AppState;
		expect(state.open?.id).toBe(next);
		expect((state.open as EntryWithSets).sets).toHaveLength(1);
	});
});

test('a set given up just before the phone is locked is soon gone', async ({ page, server }) => {
	await page.goto(`/log/${randomUUID()}?exercise=pushup`, { waitUntil: 'networkidle' });
	const running = async () =>
		((await (await fetch(`${server.url}/api/state`)).json()) as AppState).open !== null;
	await tap(page, 'Start');
	await expect.poll(running).toBe(true);
	await tap(page, 'Renunță la set');
	const show = (state: string) =>
		page.evaluate((value) => {
			Object.defineProperty(document, 'visibilityState', { value, configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
		}, state);
	await show('hidden');
	await expect.poll(running, { timeout: 20_000 }).toBe(false);
	await show('visible');
	// It can't be taken back any more.
	await expect(button(page, 'Anulează')).toHaveCount(0);
	await expect(button(page, 'Start')).toBeVisible();
});

test('a set begun behind a clock that runs fast still comes last', async ({ page, server }) => {
	// By another device, whose clock is half a minute ahead.
	const startedAt = Date.now() + 30_000;
	const { id, setIds } = await seedEntry(server.url, {
		exerciseId: 'pushup',
		startedAt,
		sets: [{ startedAt, stoppedAt: startedAt + 5000, reps: 5 }]
	});
	await page.goto(`/log/${id}?exercise=pushup`, { waitUntil: 'networkidle' });
	await tap(page, 'Start');
	await tap(page, 'Stop');
	await pick(page, 'Repetări la setul 2', '9');
	await expect(rows(page)).toHaveText([/9 repetări/, /5 repetări/]);
	await expect
		.poll(async () => (await storedSets(server.url, id)).map((s) => [s.id === setIds[0], s.reps]))
		.toEqual([
			[true, 5],
			[false, 9]
		]);
});

test('the time is right after a minute out of sight', async ({ page, server }) => {
	const id = await openNew(page, 'pushup');
	await tap(page, 'Start');
	const show = (state: string) =>
		page.evaluate((value) => {
			Object.defineProperty(document, 'visibilityState', { value, configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
		}, state);
	await show('hidden');
	await page.clock.fastForward(MIN);
	await show('visible');
	await expect(timer(page, 'Set')).toContainText(/1:0\d/);
	await tap(page, 'Stop');
	await expect
		.poll(async () => (await storedSets(server.url, id))[0]?.durationMs ?? 0)
		.toBeGreaterThanOrEqual(MIN);
	expect((await storedSets(server.url, id))[0].durationMs).toBeLessThan(MIN + 6000);
});

test('no keyboard, no obstacle, nothing cut off', async ({ page }) => {
	await page.addInitScript(() => {
		const counter = Object.assign(window as unknown as { typed: number }, { typed: 0 });
		document.addEventListener('focusin', ({ target }) => {
			if ((target as Element).matches('input, textarea')) counter.typed += 1;
		});
	});
	await page.setViewportSize({ width: 360, height: 640 });
	await openNew(page, 'deadlift');
	const check = async (name: string) => {
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		await expect(button(page, name)).toBeInViewport({ ratio: 1 });
		expect((await box(button(page, name))).height).toBeGreaterThanOrEqual(56);
		expect(await page.evaluate(() => scrollY)).toBe(0);
	};
	await check('Start');
	await tap(page, 'Start');
	await check('Stop');
	await page.clock.fastForward(20_000);
	await tap(page, 'Stop');
	await check('Start');
	await expect(button(page, 'to failure')).toBeInViewport({ ratio: 1 });
	await tap(page, 'to failure');
	await check('Start');
	await tap(page, 'Start');
	await page.clock.fastForward(20_000);
	await tap(page, 'Stop');
	expect(await page.evaluate(() => (window as unknown as { typed: number }).typed)).toBe(0);
});

test('the sound can be turned off', async ({ page }) => {
	await page.goto('/setari', { waitUntil: 'networkidle' });
	const sound = page.getByRole('switch', { name: 'Sunet la finalul pauzei' });
	await expect(sound).toBeChecked();
	await sound.tap();
	await expect(sound).not.toBeChecked();
	await page.waitForLoadState('networkidle');
	await page.reload({ waitUntil: 'networkidle' });
	await expect(sound).not.toBeChecked();
	await expectAccessible(page);
});

test.describe('a walk is one set', () => {
	test('no rest after it; finishing comes first', async ({ page, server }) => {
		const id = await openNew(page, 'walk');
		await tap(page, 'Start');
		await page.clock.fastForward(2 * MIN);
		await tap(page, 'Stop');
		await expect(heading(page)).toHaveText('Setul 1');
		await expect(timer(page, 'Set')).toContainText('2:0');
		await expect(timer(page, 'Pauză')).toHaveCount(0);
		await expect(button(page, 'Sari peste pauză')).toHaveCount(0);
		// It stands.
		await page.clock.fastForward(MIN);
		await expect(timer(page, 'Set')).toContainText('2:0');
		await expect(status(page, 'Pauză gata')).toHaveCount(0);
		await expectAccessible(page);
		// The pace is still that of the walk just done.
		await page.getByRole('radio', { name: 'Vioi' }).tap();
		await expect(rows(page)).toHaveText([/2:0\d min · vioi/]);

		await page.waitForTimeout(750);
		await tap(page, 'Încă un set');
		await expect(heading(page)).toHaveText('Setul 2');
		await page.clock.fastForward(MIN);
		await tap(page, 'Stop');
		await expect(button(page, 'Gata exercițiul')).toHaveCount(1);
		await page.waitForTimeout(750);
		await tap(page, 'Gata exercițiul');
		await expect
			.poll(async () => (await readLog(server.url, id))?.finishedAt ?? null)
			.not.toBeNull();
		expect(await storedSets(server.url, id)).toHaveLength(2);
	});

	test('on Azi it is not a rest either', async ({ page }) => {
		await openNew(page, 'walk');
		await tap(page, 'Start');
		await page.clock.fastForward(MIN);
		await tap(page, 'Stop');
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(page.getByRole('link', { name: /^Continuă: / })).toBeVisible();
		await expect(page.getByRole('timer')).toHaveCount(0);
	});
});

test('Start makes a delete final and takes its toast away', async ({ page, server }) => {
	const id = await openNew(page, 'pushup');
	await tap(page, 'Start');
	await page.clock.fastForward(20_000);
	await tap(page, 'Stop');
	await tap(page, 'Start');
	await tap(page, 'Renunță la set');
	await expect(button(page, 'Anulează')).toBeVisible();
	await tap(page, 'Start');
	await expect(page.locator('[data-slot=toast]')).toHaveCount(0);
	await expect(button(page, 'Stop')).toBeVisible();
	await expect
		.poll(async () => (await storedSets(server.url, id)).map(({ stoppedAt }) => stoppedAt === null))
		.toEqual([false, true]);
	expect(await page.evaluate(() => Object.keys(localStorage).join())).not.toContain('delete');
});

test('a set without the clock has no time, until one is chosen', async ({ page, server }) => {
	const { id } = await seedEntry(server.url, {
		exerciseId: 'pushup',
		startedAt: Date.now() - MIN,
		sets: [{ reps: 8 }]
	});
	await page.goto(`/log/${id}`, { waitUntil: 'networkidle' });
	await rows(page).first().getByRole('button').tap();
	const sheet = page.getByRole('dialog', { name: 'Setul 1' });
	const at = (name: string) =>
		sheet.getByRole('listbox', { name }).getByRole('option', { selected: true });
	await expect(at('Minute')).toHaveText('—');
	await expect(at('Secunde')).toHaveText('—');
	await pick(page, 'Secunde', '10', sheet);
	await expect(at('Minute')).toHaveText('0');
	await expect.poll(async () => (await storedSets(server.url, id))[0]?.durationMs).toBe(10_000);
});

test('a long name is whole at 360 px, and nothing moves when the set is done', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	await page.clock.install();
	await page.goto(`/log/${randomUUID()}?exercise=pushup`, { waitUntil: 'networkidle' });
	// Longer than any of the catalog, under the same rules.
	const name = page.getByRole('heading', { level: 1 }).locator('span').first();
	const long = 'Dumbbell single-leg Romanian deadlift with a pause';
	const lengthen = () =>
		page.evaluate((text) => {
			document.querySelector('h1 span')!.textContent = text;
			document.querySelector('[data-name]')?.setAttribute('data-name', text);
		}, long);
	await lengthen();
	const whole = () => name.evaluate((e) => e.scrollHeight <= e.clientHeight + 1);
	expect(await whole()).toBe(true);
	const before = await box(page.locator('header').first());
	const wide = (await box(name)).width;
	await tap(page, 'Start');
	await expect(button(page, 'Gata exercițiul')).toBeVisible();
	await lengthen();
	expect((await box(page.locator('header').first())).height).toBeCloseTo(before.height, 0);
	expect((await box(name)).width).toBeLessThan(wide);
	expect(await whole()).toBe(true);
	await expectNoSidewaysScroll(page);
});
