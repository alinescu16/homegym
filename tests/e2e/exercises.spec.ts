import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	box,
	expectAccessible,
	expectNoSidewaysScroll,
	expectStill,
	patch,
	swipe
} from './helpers';

const LIST = '/exercitii';

/** Waits for the page to be interactive: before that, presses are lost. */
async function open(page: Page, path: string): Promise<void> {
	await page.goto(path, { waitUntil: 'networkidle' });
}

const main = (page: Page) => page.getByRole('main');
const search = (page: Page) => page.getByRole('searchbox', { name: 'Caută exerciții' });
const row = (page: Page, name: string) => main(page).getByRole('link', { name });
const rows = (page: Page) => main(page).locator('li a[href^="/exercitii/"]');
const filterButton = (page: Page) => page.getByRole('button', { name: /^Filtre/ });
/** Pushes a card across by a part of its width. */
async function push(page: Page, card: Locator, part: number): Promise<void> {
	await card.scrollIntoViewIfNeeded();
	const { x, y, width, height } = await box(card);
	const from = { x: x + width * (part > 0 ? 0.3 : 0.7), y: y + height / 2 };
	await swipe(page, from, 0, { dx: width * part });
}
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Filtre' });

async function choose(page: Page, label: string, option: string): Promise<void> {
	await drawer(page).getByLabel(label, { exact: true }).click();
	await page.getByRole('option', { name: option, exact: true }).click();
	await expect(page.getByRole('listbox')).toBeHidden();
}

test.describe('preferences endpoint', () => {
	test.skip(({ viewport }) => viewport!.width >= 768, 'nothing here depends on the screen');

	test('stores what is allowed and survives a restart', async ({ request, server }) => {
		const patch = (id: string, data: unknown) =>
			request.patch(`/api/exercises/${id}/prefs`, { headers: { origin: server.url }, data });

		const hidden = await patch('squat', { hidden: true });
		expect(hidden.status()).toBe(200);
		expect(await hidden.json()).toEqual({ hidden: true, restS: null });

		await server.restart();
		const rest = await patch('squat', { restS: 15 });
		expect(await rest.json()).toEqual({ hidden: true, restS: 15 });
		expect((await patch('squat', { restS: 300 })).status()).toBe(200);
		expect(await (await patch('squat', { restS: null })).json()).toEqual({
			hidden: true,
			restS: null
		});

		for (const data of [
			{ restS: 14 },
			{ restS: 301 },
			{ restS: 20.5 },
			{ restS: '60' },
			{ hidden: 1 },
			{ steps: [] },
			{}
		]) {
			const refused = await patch('squat', data);
			expect(refused.status(), JSON.stringify(data)).toBe(400);
			expect(await refused.json()).toEqual({ error: expect.any(String) });
		}
		expect((await patch('ghost', { hidden: true })).status()).toBe(404);
		expect(server.output()).not.toContain('exercises.');
	});
});

test.describe('list', () => {
	test('shows what can be done, by muscle', async ({ page }) => {
		await open(page, '/');
		const tabs = page.getByRole('navigation', { name: 'Principal' }).getByRole('link');
		await expect(tabs).toHaveText(['Azi', 'Exerciții', 'Progres', 'Setări']);
		await tabs.nth(1).click();
		await expect(page).toHaveURL(LIST);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Exerciții');
		const headings = page.getByRole('heading', { level: 2 });
		await expect(headings.first()).toHaveText('Piept');
		await expect(headings.last()).toHaveText('Gambe');

		await expect(row(page, 'Landmine goblet squat')).toContainText('Coapse (față), Fesieri');
		await expect(row(page, 'Barbell back squat')).toHaveCount(0);
		await expect(main(page)).not.toContainText('Îți lipse');
		expect(await rows(page).count()).toBeGreaterThan(100);
		for (const found of (await rows(page).all()).slice(0, 20)) {
			expect((await box(found)).height).toBeGreaterThanOrEqual(56);
		}
	});

	test('searching keeps every letter, and Back brings it all back', async ({ page }) => {
		await open(page, LIST);
		await search(page).focus();
		await page.keyboard.type('piept', { delay: 5 });
		await expect(page).toHaveURL(`${LIST}?q=piept`);
		await expect(search(page)).toBeFocused();
		await expect(row(page, 'Dumbbell bench press')).toBeVisible();
		await expect(row(page, 'Landmine goblet squat')).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);

		await search(page).fill('');
		await expect(page).toHaveURL(LIST);
		await page.keyboard.type('squat', { delay: 5 });
		await expect(search(page)).toHaveValue('squat');
		await expect(page).toHaveURL(`${LIST}?q=squat`);
		await expect(row(page, 'Landmine goblet squat')).toBeVisible();
		await expect(row(page, 'Dumbbell bench press')).toHaveCount(0);

		// Short enough for the results not to fit.
		await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
		const names = await rows(page).allTextContents();
		await rows(page).last().scrollIntoViewIfNeeded();
		const scrolled = await page.evaluate(() => scrollY);
		expect(scrolled).toBeGreaterThan(0);
		await rows(page).last().click();
		await expect(page).toHaveURL(/\/exercitii\/[a-z0-9]+$/);
		await page.goBack();
		await expect(page).toHaveURL(`${LIST}?q=squat`);
		await expect(search(page)).toHaveValue('squat');
		expect(await rows(page).allTextContents()).toEqual(names);
		await expect.poll(() => page.evaluate(() => scrollY)).toBe(scrolled);

		await page.getByRole('navigation').getByRole('link', { name: 'Exerciții' }).click();
		await expect(page).toHaveURL(LIST);
		await expect(search(page)).toHaveValue('');
		await expect(row(page, 'Dumbbell bench press')).toBeVisible();
	});

	test('a search starts at the top of its results', async ({ page }) => {
		await open(page, LIST);
		await page.evaluate(() => scrollTo(0, 3000));
		await expect(search(page)).toBeInViewport({ ratio: 1 });
		await expect(filterButton(page)).toBeInViewport({ ratio: 1 });
		await search(page).fill('e');
		await expect(rows(page).first()).toBeInViewport({ ratio: 1 });
		const field = await box(search(page));
		expect((await box(rows(page).first())).y).toBeGreaterThanOrEqual(field.y + field.height);
	});

	test('filters: the drawer, the badges and the address', async ({ page }) => {
		await open(page, LIST);
		await expect(filterButton(page)).toHaveAccessibleName('Filtre');
		await filterButton(page).click();
		await expect(drawer(page)).toBeVisible();

		await drawer(page).getByLabel('Echipament', { exact: true }).click();
		const gear = page.getByRole('option');
		await expect(gear.first()).toHaveText('Toate');
		await expect(gear.filter({ hasText: 'Fără echipament' })).toHaveCount(1);
		// No exercise uses them.
		await expect(gear.filter({ hasText: 'Clești' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('listbox')).toBeHidden();

		await choose(page, 'Mușchi', 'Piept');
		await choose(page, 'Echipament', 'Gantere');
		const show = drawer(page).getByRole('button', { name: /^Arată \d+ (de )?exerciții$/ });
		const text = (await show.textContent())!.replace('Arată', '').trim();
		await show.click();
		await expect(drawer(page)).toBeHidden();
		await expect(filterButton(page)).toBeFocused();
		await expect(filterButton(page)).toHaveAccessibleName('Filtre, 2 active');
		await expect(page).toHaveURL(`${LIST}?muschi=chest&echipament=dumbbells`);
		await expect(main(page).getByRole('status')).toHaveText(text);
		await expect(rows(page)).toHaveCount(Number.parseInt(text));

		const badges = page.getByRole('button', { name: /^Scoate filtrul/ });
		await expect(badges).toHaveCount(2);
		for (const badge of await badges.all()) {
			expect((await box(badge)).height).toBeGreaterThanOrEqual(44);
		}
		await page.getByRole('button', { name: 'Scoate filtrul Piept' }).click();
		await expect(badges).toHaveCount(1);
		await expect(filterButton(page)).toHaveAccessibleName('Filtre, 1 activ');
		await expect(page).toHaveURL(`${LIST}?echipament=dumbbells`);
		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByRole('button', { name: 'Scoate filtrul Gantere' })).toBeVisible();
	});

	test('what cannot be done shows on request, with what is missing', async ({ page }) => {
		await open(page, LIST);
		await filterButton(page).click();
		await drawer(page).getByRole('switch', { name: 'Doar ce pot face' }).click();
		await drawer(page)
			.getByRole('button', { name: /^Arată/ })
			.click();
		await expect(
			page.getByRole('button', { name: 'Scoate filtrul Și ce nu pot face' })
		).toBeVisible();
		await expect(row(page, 'Barbell back squat')).toContainText('Îți lipsește: Rack');

		await page.request.patch('/api/equipment/bench', {
			headers: { origin: new URL(page.url()).origin },
			data: { owned: false }
		});
		await page.reload({ waitUntil: 'networkidle' });
		await expect(row(page, 'Barbell bench press')).toContainText('Îți lipsesc: Bancă, Rack');
	});

	test('a search with no doable match offers the others', async ({ page }) => {
		await open(page, LIST);
		await search(page).fill('barbell back squat');
		await expect(main(page)).toContainText('Îți lipsește echipamentul pentru ce cauți.');
		await page.getByRole('button', { name: 'Arată și ce nu pot face (1)' }).click();
		await expect(row(page, 'Barbell back squat')).toBeVisible();
		await expect(
			page.getByRole('button', { name: 'Scoate filtrul Și ce nu pot face' })
		).toBeVisible();
	});

	test('a search for a hidden exercise offers it', async ({ page, server }) => {
		await patch(server.url, '/api/exercises/goblet/prefs', { hidden: true });
		await open(page, LIST);
		await search(page).fill('landmine goblet');
		await expect(rows(page)).toHaveCount(0);
		await page.getByRole('button', { name: 'Arată și ascunse (1)' }).click();
		await expect(row(page, 'Landmine goblet squat')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Scoate filtrul Ascunse' })).toBeVisible();
		await expect(search(page)).toHaveValue('landmine goblet');
	});

	test('a search with no match leads back to the full list', async ({ page }) => {
		await open(page, LIST);
		const all = await rows(page).count();
		await search(page).fill('qqq');
		await expect(main(page)).toContainText('Niciun exercițiu găsit');
		await expect(main(page).getByRole('status')).toHaveText('0 exerciții');
		await expectAccessible(page);
		await main(page).getByText('Șterge căutarea', { exact: true }).click();
		await expect(search(page)).toHaveValue('');
		await expect(rows(page)).toHaveCount(all);
		await expect(page).toHaveURL(LIST);
	});

	test('follows the equipment', async ({ page }) => {
		await open(page, '/setari/echipament');
		await page.getByRole('switch', { name: 'Rack' }).click();
		await page.waitForLoadState('networkidle');
		await open(page, LIST);
		await expect(row(page, 'Barbell back squat')).toBeVisible();

		await open(page, '/setari/echipament');
		const on = page.getByRole('switch', { checked: true });
		for (let left = await on.count(); left > 0; left--) {
			await on.first().click();
			await expect(on).toHaveCount(left - 1);
		}
		await page.waitForLoadState('networkidle');
		await open(page, LIST);
		await expect(row(page, 'Plank').first()).toBeVisible();
		await expect(row(page, 'Landmine goblet squat')).toHaveCount(0);
	});

	test('hidden ones are found under their filter', async ({ page }) => {
		await open(page, `${LIST}?ascunse=1`);
		await expect(main(page).getByRole('status')).toHaveText('23 de exerciții');
		await expect(rows(page)).toHaveCount(23);
		for (const found of await rows(page).all()) await expect(found).toContainText('Ascuns');
	});

	test('a push to the right hides one, and among the hidden ones shows it again', async ({
		page,
		server
	}) => {
		const isHidden = () => {
			const db = new DatabaseSync(join(server.dataDir, 'homegym.db'), { readOnly: true });
			try {
				const stored = db
					.prepare(`SELECT hidden FROM exercise_prefs WHERE exercise_id = 'goblet'`)
					.get();
				return stored?.hidden ?? null;
			} finally {
				db.close();
			}
		};
		await open(page, `${LIST}?q=goblet`);
		const card = row(page, 'Landmine goblet squat');
		const line = page.getByRole('button', { name: /exerciții ascunse$/ });
		await expect(line).toHaveText('23 de exerciții ascunse');
		await push(page, card, 0.2);
		await expect(card).toBeVisible();
		expect(isHidden()).toBeNull();
		await push(page, card, 0.6);
		await expect(card).toHaveCount(0);
		await expect(page).toHaveURL(`${LIST}?q=goblet`);
		await expect.poll(isHidden).toBe(1);
		await page.getByRole('button', { name: 'Anulează' }).tap();
		await expect(card).toBeVisible();
		await expect.poll(isHidden).toBe(0);

		await push(page, card, 0.6);
		await expect(card).toHaveCount(0);
		await expect.poll(isHidden).toBe(1);
		await open(page, LIST);
		await expect(line).toHaveText('24 de exerciții ascunse');
		await line.tap();
		await expect(page).toHaveURL(`${LIST}?ascunse=1`);
		await expect(rows(page)).toHaveCount(24);
		await expectAccessible(page);
		await push(page, card, 0.6);
		await expect(card).toHaveCount(0);
		await expect.poll(isHidden).toBe(0);
		const again = page.getByRole('button', { name: /^Arată din nou/ });
		await again.first().tap();
		await expect(rows(page)).toHaveCount(22);
		await page.getByRole('button', { name: /^Filtre/ }).tap();
		await expect(page.getByRole('switch', { name: 'Ascunse (22)' })).toBeChecked();
	});

	test('the message with "Anulează" covers nothing of an open drawer', async ({ page }) => {
		await open(page, `${LIST}?q=goblet`);
		await push(page, row(page, 'Landmine goblet squat'), 0.6);
		const undo = page.getByRole('button', { name: 'Anulează' });
		await expect(undo).toBeVisible();
		await page.getByRole('button', { name: /^Filtre/ }).tap();
		await expectStill(page);
		const message = await box(page.locator('[data-slot="toast"]'));
		const sheet = await box(drawer(page));
		expect(message.y).toBeGreaterThanOrEqual(0);
		expect(message.y + message.height <= sheet.y || message.x + message.width <= sheet.x).toBe(
			true
		);
		await drawer(page)
			.getByRole('switch', { name: /^Ascunse/ })
			.tap({ timeout: 2000 });
		await expect(page).toHaveURL(/ascunse=1/);
	});

	test('no hidden ones are said to be none, and to the left the screen changes', async ({
		page,
		server
	}) => {
		await open(page, `${LIST}?ascunse=1`);
		const links = await rows(page).evaluateAll((all) =>
			all.map((one) => one.getAttribute('href')!)
		);
		for (const link of links)
			await patch(server.url, `/api/exercises/${link.split('/').at(-1)}/prefs`, { hidden: false });
		await open(page, `${LIST}?ascunse=1`);
		await expect(main(page)).toContainText('Niciun exercițiu ascuns.');
		await open(page, LIST);
		await expect(page.getByRole('button', { name: /ascunse?$/ })).toHaveCount(0);
		const { x, y, width, height } = await box(rows(page).first());
		const from = { x: x + width * 0.9, y: y + height / 2 };
		await swipe(page, { ...from, x: Math.max(from.x, page.viewportSize()!.width * 0.5) }, 0, {
			dx: -page.viewportSize()!.width * 0.4
		});
		await expect(page).toHaveURL('/progres');
	});

	const perRow = (page: Page) => page.getByRole('radiogroup', { name: 'Exerciții pe rând' });
	/** How many cards the first row has. */
	const columns = (page: Page) =>
		main(page)
			.locator('ul:has(a[href^="/exercitii/"])')
			.first()
			.evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(' ').length);

	test('two on a row, three or four on a tablet, or one', async ({ page }) => {
		await open(page, LIST);
		for (const [width, height, count] of [
			[360, 740, 2],
			[390, 844, 2],
			[820, 1180, 3],
			[1180, 820, 4]
		]) {
			await page.setViewportSize({ width, height });
			await expect.poll(() => columns(page)).toBe(count);
			await expectNoSidewaysScroll(page);
			// Whole names, and cards of one height on a row.
			const { cut, uneven } = await rows(page).evaluateAll((cards) => {
				const tops = new Map<string, Set<number>>();
				for (const card of cards) {
					const { top, height } = card.getBoundingClientRect();
					const key = String(Math.round(top));
					tops.set(key, (tops.get(key) ?? new Set()).add(Math.round(height)));
				}
				return {
					cut: cards.filter((card) => card.scrollWidth > card.clientWidth).length,
					uneven: [...tops.values()].filter((heights) => heights.size > 1).length
				};
			});
			expect({ cut, uneven }).toEqual({ cut: 0, uneven: 0 });
		}
		await perRow(page).getByRole('radio', { name: '1 pe rând' }).click();
		await expect.poll(() => columns(page)).toBe(1);
		await expectNoSidewaysScroll(page);
		await page.setViewportSize({ width: 360, height: 740 });
		expect(await columns(page)).toBe(1);
		await expectNoSidewaysScroll(page);
	});

	test('one on a row is kept on the device, and is there at the first paint', async ({ page }) => {
		await open(page, LIST);
		for (const option of await perRow(page).getByRole('radio').all()) {
			const { width, height } = await box(option);
			expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
		}
		await perRow(page).getByRole('radio', { name: '1 pe rând' }).click();
		await expect.poll(() => columns(page)).toBe(1);
		await expectAccessible(page);
		await open(page, '/adauga');
		await expect(perRow(page).getByRole('radio', { name: '1 pe rând' })).toBeChecked();

		// Without the app's own code there is only what the server sent.
		await page.route(/\/_app\/.*\.js/, (route) => route.abort());
		await page.goto(LIST);
		expect(await columns(page)).toBe(1);
		await page.unroute(/\/_app\/.*\.js/);

		await open(page, LIST);
		await perRow(page).getByRole('radio', { name: '2 pe rând' }).click();
		await page.reload({ waitUntil: 'networkidle' });
		expect(await columns(page)).toBeGreaterThan(1);
	});

	test('passes axe and fits a width of 360 px', async ({ page }) => {
		await open(page, LIST);
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await filterButton(page).click();
		await expect(drawer(page)).toBeVisible();
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		await page.keyboard.press('Escape');
		await open(page, `${LIST}?toate=1&muschi=quads&echipament=bar&nivel=2`);
		await expectNoSidewaysScroll(page);
	});
});

test.describe('list used by other screens', () => {
	test.use({ serverEnv: { DEV_UI: '1' } });

	test('pick: a tap reports the exercise once and stays', async ({ page }) => {
		await open(page, '/dev/ui');
		const list = page.getByTestId('exercise-pick');
		await list.getByRole('button', { name: 'Landmine goblet squat' }).click();
		await expect(page.getByTestId('exercise-pick-value')).toHaveText('goblet');
		await expect(page).toHaveURL('/dev/ui');
	});

	test('multi: a selection survives a search that hides it', async ({ page }) => {
		await open(page, '/dev/ui');
		const list = page.getByTestId('exercise-multi');
		const value = page.getByTestId('exercise-multi-value');
		const goblet = list.getByRole('button', { name: 'Landmine goblet squat' });
		const bench = list.getByRole('button', { name: 'Barbell floor press' });
		await expect(goblet).toHaveAttribute('aria-pressed', 'false');
		await goblet.click();
		await bench.click();
		await expect(goblet).toHaveAttribute('aria-pressed', 'true');
		await expect(value).toHaveText('goblet, floorpress');
		await list.getByRole('searchbox').fill('floor');
		await expect(goblet).toHaveCount(0);
		await bench.click();
		await expect(value).toHaveText('goblet');
		await list.getByRole('searchbox').fill('');
		await expect(goblet).toHaveAttribute('aria-pressed', 'true');
		await expect(bench).toHaveAttribute('aria-pressed', 'false');
		await expect(page).toHaveURL('/dev/ui');
	});
});

test.describe('exercise page', () => {
	const PAGE = `${LIST}/squat`;
	const heading = (page: Page, level: number) => page.getByRole('heading', { level });
	const menuButton = (page: Page) => page.getByRole('button', { name: 'Mai multe' });
	const back = (page: Page) => page.getByRole('link', { name: 'Înapoi' });

	async function choose(page: Page, item: string): Promise<void> {
		await menuButton(page).click();
		await page.getByRole('menuitem', { name: item, exact: true }).click();
		await expect(page.getByRole('menu')).toBeHidden();
	}

	test('says what, how much, how and why', async ({ page }) => {
		await open(page, PAGE);
		await expect(heading(page, 1)).toHaveText('Barbell back squat');
		await expect(main(page)).toContainText('Principal: Coapse (față), Fesieri');
		await expect(main(page)).toContainText('Ajută: Abdomen și trunchi, Coapse (spate), Spate');
		await expect(main(page)).toContainText('3 × 5–8 repetări');
		await expect(main(page)).toContainText('Pauză 2:00');
		await expect(main(page)).toContainText('Îți lipsește: Rack');
		await expect(heading(page, 2)).toHaveText(['Cum se face', 'De ce', 'Mai ușor', 'Mai greu']);
		await expect(main(page).locator('ol > li')).toHaveCount(3);
		await expect(main(page).getByText('Pauză de 2 secunde jos')).toBeVisible();
		await expect(main(page).getByRole('link', { name: 'Pauză de 2' })).toHaveCount(0);
		await expect(page.getByText('Începe', { exact: true })).toHaveCount(0);

		await main(page).getByRole('link', { name: 'Landmine goblet squat' }).click();
		await expect(page).toHaveURL(`${LIST}/goblet`);
		await expect(heading(page, 1)).toHaveText('Landmine goblet squat');
		await expect(main(page)).not.toContainText('Îți lips');
	});

	test('an unknown exercise is not found', async ({ page }) => {
		const response = await page.goto(`${LIST}/nimic`);
		expect(response?.status()).toBe(404);
		await expect(heading(page, 1)).toHaveText('Pagina nu există');
	});

	test('"Înapoi" returns to the list as it was left', async ({ page }) => {
		await open(page, PAGE);
		await back(page).click();
		await expect(page).toHaveURL(LIST);

		await search(page).fill('goblet');
		await expect(page).toHaveURL(`${LIST}?q=goblet`);
		await row(page, 'Landmine goblet squat').click();
		await main(page).getByRole('link', { name: 'Barbell back squat' }).click();
		await expect(page).toHaveURL(PAGE);
		await back(page).click();
		await expect(page).toHaveURL(`${LIST}?q=goblet`);
		await expect(search(page)).toHaveValue('goblet');
	});

	test('"Înapoi" keeps the place in the list', async ({ page }) => {
		await open(page, LIST);
		await page.evaluate(() => scrollTo(0, 3000));
		const visible = rows(page).nth(45);
		await visible.scrollIntoViewIfNeeded();
		const scrolled = await page.evaluate(() => scrollY);
		expect(scrolled).toBeGreaterThan(500);
		await visible.click();
		await expect(heading(page, 2).first()).toHaveText('Cum se face');
		await back(page).click();
		await expect(page).toHaveURL(LIST);
		await expect.poll(() => page.evaluate(() => scrollY)).toBe(scrolled);
	});

	test('hiding can be undone, and lasts', async ({ page, server }) => {
		await open(page, `${LIST}/goblet`);
		const hidden = main(page).getByText('Ascuns', { exact: true });
		await choose(page, 'Ascunde exercițiul');
		await expect(hidden).toBeVisible();
		await expect(page.getByRole('region', { name: 'Notificări' })).toContainText(
			'Exercițiul e ascuns.'
		);
		await page.getByRole('button', { name: 'Anulează' }).click();
		await expect(hidden).toHaveCount(0);
		await page.waitForLoadState('networkidle');
		await page.reload({ waitUntil: 'networkidle' });
		await expect(hidden).toHaveCount(0);

		const saved = page.waitForResponse((r) => r.request().method() === 'PATCH');
		await choose(page, 'Ascunde exercițiul');
		await expect(hidden).toBeVisible();
		expect((await saved).ok()).toBe(true);
		await open(page, LIST);
		await expect(row(page, 'Landmine goblet squat')).toHaveCount(0);
		await server.restart();
		await open(page, `${LIST}?ascunse=1`);
		await row(page, 'Landmine goblet squat').click();
		await choose(page, 'Arată din nou');
		await expect(hidden).toHaveCount(0);
		await page.waitForLoadState('networkidle');
		await open(page, LIST);
		await expect(row(page, 'Landmine goblet squat')).toBeVisible();
	});

	test('undoing on another exercise brings back the first one', async ({ page }) => {
		await open(page, PAGE);
		await choose(page, 'Ascunde exercițiul');
		await main(page).getByRole('link', { name: 'Landmine goblet squat' }).click();
		await expect(heading(page, 1)).toHaveText('Landmine goblet squat');
		// Only at the link to the one that was hidden.
		const hidden = main(page).getByText('Ascuns', { exact: true });
		await expect(hidden).toHaveCount(1);
		await expect(
			page.locator('section').filter({ has: page.getByText('Ascuns', { exact: true }) })
		).toContainText('Mai');
		const saved = page.waitForResponse((r) => r.request().postData() === '{"hidden":false}');
		await page.getByRole('button', { name: 'Anulează' }).click();
		expect((await saved).url()).toContain('/squat/prefs');
		await open(page, PAGE);
		await expect(main(page).getByText('Ascuns', { exact: true })).toHaveCount(0);
	});

	test('the rest has its own wheel', async ({ page }) => {
		await open(page, PAGE);
		await choose(page, 'Pauza între seturi');
		const sheet = page.getByRole('dialog', { name: 'Pauza între seturi' });
		const options = sheet.getByRole('option');
		await expect(options).toHaveCount(20);
		await expect(options.first()).toHaveText('0:15');
		await expect(options.last()).toHaveText('5:00');
		await expect(sheet.getByRole('option', { selected: true })).toHaveText('2:00');
		await expect(sheet.getByRole('button', { name: /^Revino/ })).toHaveCount(0);
		await expectAccessible(page);
		await sheet.getByRole('listbox').focus();
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowUp');
		await expect(sheet.getByRole('option', { selected: true })).toHaveText('1:30');
		await sheet.getByRole('button', { name: 'Salvează' }).click();
		await expect(sheet).toBeHidden();
		await expect(main(page)).toContainText('Pauză 1:30');
		await page.waitForLoadState('networkidle');
		await page.reload({ waitUntil: 'networkidle' });
		await expect(main(page)).toContainText('Pauză 1:30');

		await choose(page, 'Pauza între seturi');
		await expect(sheet.getByRole('option', { selected: true })).toHaveText('1:30');
		await sheet.getByRole('button', { name: 'Revino la 2:00' }).click();
		await expect(sheet).toBeHidden();
		await expect(main(page)).toContainText('Pauză 2:00');
	});

	test('a wheel just opened counts quick taps and keys', async ({ page }) => {
		await open(page, PAGE);
		await choose(page, 'Pauza între seturi');
		const sheet = page.getByRole('dialog', { name: 'Pauza între seturi' });
		const chosen = sheet.getByRole('option', { selected: true });
		await expect(chosen).toHaveText('2:00');
		await page.waitForTimeout(1000);
		const { x, y, width, height } = await box(sheet.getByRole('listbox'));
		const below = [x + width / 2, y + height / 2 + 48] as const;
		await page.touchscreen.tap(...below);
		await page.waitForTimeout(150);
		await page.touchscreen.tap(...below);
		await expect(chosen).toHaveText('2:30');
		await page.waitForTimeout(600);
		await expect(chosen).toHaveText('2:30');
		await sheet.getByRole('listbox').focus();
		for (let press = 0; press < 5; press++) await page.keyboard.press('ArrowUp');
		await expect(chosen).toHaveText('1:15');
		await page.waitForTimeout(600);
		await expect(chosen).toHaveText('1:15');
	});

	test('passes axe, with the menu too, and fits a width of 360 px', async ({ page }) => {
		await open(page, PAGE);
		await expectAccessible(page);
		await menuButton(page).click();
		await expect(page.getByRole('menuitem')).toHaveText([
			'Pauza între seturi',
			'Ascunde exercițiul'
		]);
		await expectAccessible(page);
		for (const item of await page.getByRole('menuitem').all()) {
			expect((await box(item)).height).toBeGreaterThanOrEqual(44);
		}
		await page.keyboard.press('Escape');
		await expect(menuButton(page)).toBeFocused();

		await page.setViewportSize({ width: 360, height: 640 });
		await open(page, `${LIST}/sumodl`);
		await expectNoSidewaysScroll(page);
		const title = heading(page, 1);
		await expect(title).toHaveText('Barbell sumo deadlift from blocks');
		expect(await title.evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true);
	});

	test('without a media folder there is no trace of media', async ({ page }) => {
		const requests: string[] = [];
		page.on('request', (request) => requests.push(new URL(request.url()).pathname));
		await open(page, PAGE);
		await expect(main(page).locator('video, img')).toHaveCount(0);
		await expect(main(page)).not.toContainText('human-muscle-rig');
		expect(requests.filter((path) => path.startsWith('/media'))).toEqual([]);
	});

	test.describe('with media', () => {
		test.use({ serverEnv: { MEDIA_DIR: resolve('tests/e2e/media') } });

		const CREDIT =
			'Model 3D: human-muscle-rig © 2026 Robin Neubauer, CC BY 4.0, modificat, adaptat din BodyParts3D © DBCLS, CC BY 4.0';
		const paused = (page: Page) =>
			page.locator('video').evaluate((video: HTMLVideoElement) => video.paused);
		const watch = (page: Page) => {
			const files = new Set<string>();
			page.on('request', (request) => {
				const { pathname } = new URL(request.url());
				if (pathname.startsWith('/media/')) files.add(pathname.slice(7));
			});
			return files;
		};

		test('the video plays by itself and can be stopped', async ({ page }, { project }) => {
			const files = watch(page);
			await open(page, PAGE);
			await expect.poll(() => paused(page)).toBe(false);
			const video = page.locator('video');
			await expect(video).toHaveJSProperty('muted', true);
			await expect(video).toHaveJSProperty('loop', true);
			await expect(video).toHaveAttribute('playsinline');
			await expect
				.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
				.toBeGreaterThan(0);
			await expect(main(page).getByText(CREDIT, { exact: true })).toBeVisible();
			expect([...files].filter((name) => name.endsWith('.mp4'))).toEqual(['squat.mp4']);
			await expectAccessible(page);

			const { x, y, width, height } = await box(video);
			expect(width / height).toBeCloseTo(6 / 5, 1);
			const steps = await box(heading(page, 2).first());
			if (project.name === 'phone') expect(steps.y).toBeGreaterThan(y + height);
			else expect(steps.x).toBeGreaterThan(x + width);

			await page.getByRole('button', { name: 'Oprește videoul' }).click();
			await expect.poll(() => paused(page)).toBe(true);
			await expect(page.getByRole('button', { name: 'Pornește videoul' })).toBeVisible();
		});

		test('its picture is on its card, and the others have no empty place', async ({ page }) => {
			await open(page, `${LIST}?toate=1&q=squat`);
			const picture = row(page, 'Barbell back squat').locator('img');
			await expect(picture).toHaveJSProperty('complete', true);
			const { width, height } = await box(picture);
			expect(width / height).toBeCloseTo(6 / 5, 1);
			await expect(main(page).locator('img')).toHaveCount(1);
			await expect(
				main(page).locator('[data-screen]:not([inert])').getByText(CREDIT, { exact: true })
			).toHaveCount(1);
			await expectAccessible(page);
			await open(page, `${LIST}?q=plank`);
			await expect(main(page).locator('[data-screen]:not([inert])')).not.toContainText(
				'human-muscle-rig'
			);
		});

		test('an exercise without files shows none', async ({ page }) => {
			const files = watch(page);
			await open(page, PAGE);
			await main(page).getByRole('link', { name: 'Landmine goblet squat' }).click();
			await expect(heading(page, 1)).toHaveText('Landmine goblet squat');
			await expect(page.locator('video')).toHaveCount(0);
			await expect(main(page)).not.toContainText('human-muscle-rig');
			files.clear();
			await open(page, `${LIST}/goblet`);
			expect([...files]).toEqual([]);
		});

		test.describe('reduced motion', () => {
			test.use({ contextOptions: { reducedMotion: 'reduce' } });

			test('the picture stays until asked', async ({ page }) => {
				const files = watch(page);
				await open(page, PAGE);
				expect(await paused(page)).toBe(true);
				expect([...files]).toEqual(['squat.jpg']);
				await page.getByRole('button', { name: 'Pornește videoul' }).click();
				await expect.poll(() => paused(page)).toBe(false);
			});
		});
	});
});

test.describe('videos in the list', () => {
	/** All of one muscle group, so that the list is longer than the screen. */
	const IDS =
		'bandpress bench floorpress closegrip diamond declinepushup handlepushup chest dbbench dbfloor squeeze pushup incline kneepushup fullpushup trxpress trxpushup wallpushup'.split(
			' '
		);
	/** Of 30 a second; the video has one second. */
	const START_FRAME = 15;
	/** Its video is one that no browser can read. */
	const BROKEN = IDS[1];

	test.use({
		// eslint-disable-next-line no-empty-pattern -- Playwright wants the pattern
		serverEnv: async ({}, use) => {
			const dir = mkdtempSync(join(tmpdir(), 'homegym-media-'));
			const from = resolve('tests/e2e/media');
			for (const id of IDS) {
				copyFileSync(join(from, 'squat.jpg'), join(dir, `${id}.jpg`));
				const video = id === BROKEN ? 'squat.jpg' : 'squat-s.mp4';
				copyFileSync(join(from, video), join(dir, `${id}-s.mp4`));
			}
			writeFileSync(join(dir, 'posters.json'), JSON.stringify({ [IDS[0]]: START_FRAME }));
			await use({ MEDIA_DIR: dir });
			rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
		}
	});

	const PATH = `${LIST}?toate=1&muschi=chest`;
	const card = (page: Page, id: string) => main(page).locator(`a[href="${LIST}/${id}"]`);
	/** Of every card with a video: whether it moves, and how much of it is on the screen. */
	const videos = (page: Page) =>
		main(page)
			.locator('video')
			.evaluateAll((all) =>
				(all as HTMLVideoElement[]).map((video) => {
					const { top, bottom, height } = video.getBoundingClientRect();
					const seen = Math.min(bottom, innerHeight) - Math.max(top, 0);
					return { id: video.closest('a')!.pathname, moves: !video.paused, seen: seen / height };
				})
			);

	test('play only while their card is on the screen', async ({ page }) => {
		await page.setViewportSize({ width: page.viewportSize()!.width, height: 640 });
		await open(page, PATH);
		await expect(card(page, IDS[0]).locator('img')).toBeVisible();
		await expect(main(page).locator('img')).toHaveCount(IDS.length);
		const first = card(page, IDS[0]).locator('video');
		await expect(first).toHaveJSProperty('paused', false);
		await expect(first).toHaveCSS('opacity', '1');
		for (const [name, value] of Object.entries({ muted: true, loop: true, controls: false })) {
			await expect(first).toHaveJSProperty(name, value);
		}
		await expect(first).toHaveAttribute('playsinline');
		const before = await videos(page);
		expect(before.length).toBeLessThan(IDS.length);
		expect(before.every(({ seen }) => seen >= 0.45)).toBe(true);
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);

		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
		await expect(card(page, IDS.at(-1)!).locator('video')).toHaveJSProperty('paused', false);
		// It keeps its file and its place.
		await expect(first).toHaveJSProperty('paused', true);
		const place = await first.evaluate((v: HTMLVideoElement) => v.currentTime);
		await page.waitForTimeout(400);
		await expect(first).toHaveJSProperty('currentTime', place);
		await expect(first).toHaveCSS('opacity', '1');
		await expect
			.poll(async () => (await videos(page)).every(({ moves, seen }) => moves === seen >= 0.5))
			.toBe(true);

		await page.evaluate(() => scrollTo(0, 0));
		await expect(first).toHaveJSProperty('paused', false);
		await card(page, IDS[0]).click();
		await expect(page).toHaveURL(`${LIST}/${IDS[0]}`);
	});

	test('one that is seen starts again only at its end', async ({ page, server }) => {
		await page.addInitScript(() => {
			const own = window as unknown as { jumps: string[] };
			own.jumps = [];
			const last = new Map<HTMLVideoElement, number>();
			document.addEventListener('emptied', () => own.jumps.push('emptied'), true);
			const look = () => {
				for (const video of document.querySelectorAll('video')) {
					const [was, at] = [last.get(video) ?? 0, video.currentTime];
					const isLoop = was > 0.6 && at < 0.4;
					if (at < was && !isLoop) own.jumps.push(`${was} → ${at}`);
					last.set(video, at);
				}
				requestAnimationFrame(look);
			};
			look();
		});
		await open(page, PATH);
		await expect(card(page, IDS[0]).locator('video')).toHaveCSS('opacity', '1');
		// The one that can't be read is made again, to try once more.
		const good = main(page).locator(`a:not([href$="/${BROKEN}"]) video`);
		const all = await good.elementHandles();
		expect(all.length).toBeGreaterThan(1);
		// The list looks at the clock every 5 s.
		await page.waitForTimeout(11_000);
		const answered = page.waitForResponse((response) => response.url().includes('/api/state'));
		await patch(server.url, `/api/exercises/${IDS[2]}/prefs`, { restS: 75 });
		await answered;
		await page.waitForTimeout(500);
		for (const by of [60, -60, 700, 700, -1400]) {
			await page.mouse.move(200, 400);
			await page.mouse.wheel(0, by);
			await page.waitForTimeout(500);
		}
		expect(await page.evaluate(() => (window as unknown as { jumps: string[] }).jumps)).toEqual([]);
		for (const one of all) expect(await one.evaluate((video) => video.isConnected)).toBe(true);
	});

	test('it takes the place of its picture at the moment of the picture', async ({ page }) => {
		await page.addInitScript(() => {
			new MutationObserver((changes) => {
				for (const { target } of changes) {
					if (!(target instanceof HTMLVideoElement) || target.matches('.opacity-0')) continue;
					target.dataset.shownAt ??= String(target.currentTime);
				}
			}).observe(document, { subtree: true, attributeFilter: ['class'] });
		});
		await open(page, PATH);
		const first = card(page, IDS[0]).locator('video');
		await expect(first).toHaveAttribute('data-shown-at');
		const at = Number(await first.getAttribute('data-shown-at'));
		expect(at).toBeGreaterThan(0.45);
	});

	test('those of the next rows come before they are seen, and only those', async ({ page }) => {
		const asked: string[] = [];
		const fromCache: string[] = [];
		page.on('request', (request) => {
			const { pathname } = new URL(request.url());
			if (!pathname.endsWith('.mp4')) return;
			asked.push(pathname.slice('/media/'.length, -'-s.mp4'.length));
		});
		const session = await page.context().newCDPSession(page);
		await session.send('Network.enable');
		session.on('Network.responseReceived', ({ response }) => {
			if (response.fromDiskCache && response.url.includes('.mp4')) fromCache.push(response.url);
		});
		await page.setViewportSize({ width: page.viewportSize()!.width, height: 640 });
		await open(page, PATH);
		const perRow = await main(page)
			.locator('ul:has(img)')
			.evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(' ').length);
		const shown = async () => (await videos(page)).map(({ id }) => id.split('/').at(-1)!);
		await expect.poll(async () => (await shown()).length).toBeGreaterThan(0);
		const first = await shown();
		await expect.poll(() => new Set(asked).size).toBeGreaterThanOrEqual(first.length + perRow);
		// Time to ask for more, if it would.
		await page.waitForTimeout(800);
		const early = new Set(asked);
		expect(early.size).toBeLessThanOrEqual(first.length + 2 * perRow);
		expect(early.size).toBeLessThan(IDS.length);

		await page.mouse.move(200, 400);
		await page.mouse.wheel(0, 260);
		await expect
			.poll(async () => (await shown()).filter((id) => !first.includes(id)).length)
			.toBeGreaterThan(0);
		const next = (await shown()).filter((id) => !first.includes(id));
		expect(next.filter((id) => !early.has(id))).toEqual([]);
		await expect.poll(() => fromCache.length).toBeGreaterThan(0);
	});

	test('nothing is fetched ahead when data is to be saved', async ({ page }) => {
		await page.addInitScript(() =>
			Object.defineProperty(navigator, 'connection', { value: { saveData: true } })
		);
		const asked = new Set<string>();
		page.on('request', (request) => {
			if (request.url().includes('.mp4')) asked.add(new URL(request.url()).pathname);
		});
		await open(page, PATH);
		await expect(card(page, IDS[0]).locator('video')).toHaveJSProperty('paused', false);
		await page.waitForTimeout(800);
		expect(asked.size).toBe((await videos(page)).length);
	});

	test('one that cannot be read leaves the picture', async ({ page }) => {
		await open(page, PATH);
		await expect(card(page, IDS[0]).locator('video')).toHaveCSS('opacity', '1');
		await expect(card(page, BROKEN).locator('img')).toBeVisible();
		await expect(card(page, BROKEN).locator('video')).toHaveCSS('opacity', '0');
	});

	test('one on a row: above the text on a phone, beside it on a tablet', async ({ page }, {
		project
	}) => {
		await open(page, PATH);
		await page.getByRole('radio', { name: '1 pe rând' }).click();
		const picture = await box(card(page, IDS[0]).locator('img'));
		const name = await box(card(page, IDS[0]).locator('[lang=en]'));
		expect(picture.width / picture.height).toBeCloseTo(6 / 5, 1);
		if (project.name === 'phone') expect(name.y).toBeGreaterThan(picture.y + picture.height);
		else expect(name.x).toBeGreaterThan(picture.x + picture.width);
		await expectNoSidewaysScroll(page);
	});

	test('also where exercises are picked, with one credit', async ({ page }) => {
		await open(page, '/adauga');
		await expect(main(page).locator('video').first()).toHaveJSProperty('paused', false);
		await expect(main(page).getByText(/^Model 3D: human-muscle-rig/)).toHaveCount(1);
		await expectAccessible(page);
	});

	test.describe('reduced motion', () => {
		test.use({ contextOptions: { reducedMotion: 'reduce' } });

		test('only the pictures', async ({ page }) => {
			const files: string[] = [];
			page.on('request', (request) => files.push(new URL(request.url()).pathname));
			await open(page, PATH);
			await expect(card(page, IDS[0]).locator('img')).toHaveJSProperty('complete', true);
			await page.waitForTimeout(600);
			await expect(main(page).locator('video')).toHaveCount(0);
			expect(files.filter((path) => path.endsWith('.mp4'))).toEqual([]);
		});
	});
});
