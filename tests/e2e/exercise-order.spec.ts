import type { Locator, Page } from '@playwright/test';
import { addDays, atTime, dayOf, weekOf } from '../../src/lib/domain/day';
import { doneText } from '../../src/lib/domain/week-done';
import { expect, test } from './fixtures';
import {
	box,
	eveningTz,
	expectAccessible,
	expectNoSidewaysScroll,
	seedEntry,
	send,
	swipe
} from './helpers';

const TZ = eveningTz();
test.setTimeout(60_000);
test.use({ serverEnv: { APP_TZ: TZ, DEV_UI: '1' } });

const LIST = '/exercitii';
const open = (page: Page, path = LIST) => page.goto(path, { waitUntil: 'networkidle' });
const order = (page: Page) => page.getByLabel('Sortează după', { exact: true });
const headings = (page: Page) => page.getByRole('main').getByRole('heading', { level: 2 });
const cards = (page: Page) => page.getByRole('main').locator('li a[href^="/exercitii/"]');
const names = (page: Page) => cards(page).locator('span[lang="en"]').allTextContents();

async function sort(page: Page, by: string): Promise<void> {
	await order(page).tap();
	await page.getByRole('option', { name: by, exact: true }).tap();
	await expect(page.getByRole('listbox')).toBeHidden();
	await expect(order(page)).toContainText(by);
}

test.describe('sorting', () => {
	test('by muscle, equipment, difficulty and name, kept in the address', async ({ page }) => {
		await open(page);
		await expect(order(page)).toContainText('Mușchi');
		await expect(headings(page).first()).toHaveText('Piept');
		const all = (await names(page)).toSorted();

		await sort(page, 'Echipament');
		await expect(page).toHaveURL(`${LIST}?sortare=echipament`);
		await expect(headings(page).first()).toHaveText('Fără echipament');
		await expect(headings(page).nth(1)).toHaveText('Bară olimpică');
		await expect(order(page)).toBeFocused();
		await expect(page.getByRole('button', { name: 'Filtre', exact: true })).toBeVisible();
		const landmine = page.locator('section', {
			has: page.getByRole('heading', { name: 'Landmine', exact: true })
		});
		await expect(landmine.getByRole('link', { name: 'Landmine goblet squat' })).toBeVisible();
		expect((await names(page)).toSorted()).toEqual(all);
		await expectAccessible(page);

		await sort(page, 'Dificultate');
		await expect(headings(page)).toHaveText(['Pentru început', 'Mediu', 'Avansat']);
		await page.reload({ waitUntil: 'networkidle' });
		await expect(headings(page)).toHaveText(['Pentru început', 'Mediu', 'Avansat']);

		await sort(page, 'Nume');
		await expect(headings(page)).toHaveCount(0);
		const sorted = await names(page);
		expect(sorted).toEqual(all.toSorted(new Intl.Collator('ro').compare));
		await sort(page, 'Mușchi');
		await expect(page).toHaveURL(LIST);
	});

	test('is remembered, and is no filter', async ({ page }) => {
		await open(page);
		await sort(page, 'Echipament');
		await open(page, '/adauga');
		await expect(order(page)).toContainText('Echipament');
		await open(page);
		await expect(headings(page).first()).toHaveText('Fără echipament');

		await page.getByRole('searchbox').fill('qqq');
		await page.getByRole('button', { name: 'Șterge căutarea' }).last().tap();
		await expect(order(page)).toContainText('Echipament');
		await open(page, `${LIST}?echipament=dumbbells&sortare=echipament`);
		await expect(headings(page)).toHaveText(['Gantere']);
		await page.getByRole('button', { name: 'Scoate filtrul Gantere' }).tap();
		await expect(page).toHaveURL(`${LIST}?sortare=echipament`);
		await open(page, `${LIST}?muschi=chest`);
		await sort(page, 'Mușchi');
		await expect(headings(page)).toHaveText(['Piept']);
	});

	test('by keys, from the top of the list, and it fits a phone', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await open(page);
		await page.evaluate(() => scrollTo(0, 4000));
		await order(page).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('listbox')).toBeVisible();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(order(page)).toContainText('Echipament');
		await expect(order(page)).toBeFocused();
		await expect(cards(page).first()).toBeInViewport();
		await expectNoSidewaysScroll(page);
		const field = await box(page.getByRole('searchbox'));
		const button = await box(order(page));
		const filter = await box(page.getByRole('button', { name: 'Filtre', exact: true }));
		expect(Math.min(button.height, button.width)).toBeGreaterThanOrEqual(44);
		expect(field.width).toBeGreaterThan(110);
		expect(field.x + field.width).toBeLessThanOrEqual(filter.x);
		// On the line of the switch for the cards on a row, just before it.
		const perRow = await box(page.getByRole('radiogroup', { name: 'Exerciții pe rând' }));
		expect(button.y).toBeGreaterThanOrEqual(field.y + field.height);
		expect(button.x + button.width).toBeLessThanOrEqual(perRow.x);
		expect(Math.abs(button.y + button.height / 2 - perRow.y - perRow.height / 2)).toBeLessThan(2);
	});
});

test.describe('done this week', () => {
	const today = () => dayOf(Date.now(), TZ);
	const seed = (url: string, exerciseId: string, day: string) =>
		seedEntry(url, {
			exerciseId,
			startedAt: atTime(day, '11:00', TZ),
			finished: true,
			sets: [
				{
					startedAt: atTime(day, '11:00', TZ),
					stoppedAt: atTime(day, '11:00', TZ) + 30_000,
					reps: 8
				}
			]
		});
	const goblet = (page: Page) => page.getByRole('main').locator('a[href="/exercitii/goblet"]');
	const badge = (card: Locator) => card.locator('[data-tip-anchor]');
	const tip = (page: Page) => page.getByRole('tooltip');

	/** Presses and holds a finger; it lifts at the end. */
	async function hold(page: Page, on: Locator, ms: number): Promise<void> {
		await on.scrollIntoViewIfNeeded();
		const { x, y, width, height } = await box(on);
		await swipe(page, { x: x + width / 2, y: y + height / 2 }, 0, { steps: 1, holdMs: ms });
	}

	test('a mark, with the days in the name of the card', async ({ page, server }) => {
		const monday = weekOf(today())[0];
		const days = [...new Set([monday, today()])];
		for (const day of days) await seed(server.url, 'goblet', day);
		await seed(server.url, 'floorpress', addDays(monday, -1));
		await open(page, `${LIST}?sortare=nume`);
		// Among the recent ones and in the list.
		const text = doneText(days, today());
		await expect(goblet(page)).toHaveCount(2);
		for (const card of await goblet(page).all()) {
			await expect(badge(card)).toBeVisible();
			await expect(card).toHaveAccessibleName(new RegExp(text));
		}
		await expect(badge(page.getByRole('main'))).toHaveCount(2);
		await expectAccessible(page);

		await open(page, '/adauga');
		await expect(
			page.getByRole('button', { name: new RegExp(`Landmine goblet squat.*${text}`) }).first()
		).toBeVisible();
		await open(page, '/plan/adauga');
		const card = page.getByRole('button', { name: /Landmine goblet squat/ });
		await expect(badge(card)).toBeVisible();
		await expect(card).toHaveAttribute('aria-pressed', 'false');
	});

	test('the days show by mouse and by keys', async ({ page, server }) => {
		await seed(server.url, 'goblet', today());
		await open(page);
		await expect(tip(page)).toBeHidden();
		await goblet(page).first().hover();
		await expect(tip(page)).toHaveText('Făcut azi');
		await expect(tip(page)).toBeVisible();
		await page.mouse.move(2, 2);
		await expect(tip(page)).toBeHidden();
		await order(page).focus();
		for (let n = 0; n < 6 && !(await tip(page).isVisible()); n++) await page.keyboard.press('Tab');
		await expect(tip(page)).toBeVisible();
		await expect(goblet(page).first()).toBeFocused();
		await expectAccessible(page);
		await page.keyboard.press('Escape');
		await expect(tip(page)).toBeHidden();
	});

	test('held by a finger it shows, and nothing opens', async ({ page, server }) => {
		await seed(server.url, 'goblet', today());
		await open(page);
		const card = goblet(page).first();
		// The browser's own menu comes while the finger is still down.
		await card.evaluate((element) =>
			element.addEventListener(
				'pointerdown',
				() =>
					setTimeout(() => {
						const menu = new Event('contextmenu', { bubbles: true, cancelable: true });
						element.setAttribute('data-menu', String(element.dispatchEvent(menu)));
					}, 600),
				{ once: true }
			)
		);
		await hold(page, card, 900);
		await expect(tip(page)).toBeVisible();
		await page.waitForTimeout(400);
		await expect(tip(page)).toBeVisible();
		await expect(page).toHaveURL(LIST);
		await expect(card).toHaveAttribute('data-menu', 'false');

		// A tap elsewhere puts it away, and a short one on the card opens it as ever.
		await page.getByRole('heading', { level: 1 }).tap();
		await expect(tip(page)).toBeHidden();
		await card.tap();
		await expect(page).toHaveURL(`${LIST}/goblet`);
	});

	test('scrolling gives it up, or puts it away', async ({ page, server }) => {
		await seed(server.url, 'goblet', today());
		await open(page);
		const card = goblet(page).first();
		const { x, y, width, height } = await box(card);
		const from = { x: x + width / 2, y: y + height / 2 };
		await swipe(page, from, -120, { holdMs: 700 });
		await expect(tip(page)).toBeHidden();
		await expect(page).toHaveURL(LIST);
		await page.evaluate(() => scrollTo(0, 0));
		await hold(page, card, 800);
		await expect(tip(page)).toBeVisible();
		await page.evaluate(() => scrollBy(0, 200));
		await expect(tip(page)).toBeHidden();
	});

	test('goes away with the last set, removed on another device', async ({ page, server }) => {
		const { id, setIds } = await seed(server.url, 'goblet', today());
		expect(id).toBeTruthy();
		await open(page, `${LIST}?q=landmine+goblet`);
		const mark = badge(goblet(page).first());
		await expect(mark).toBeVisible();
		const at = Date.now();
		await send(server.url, 'PATCH', `/api/sets/${setIds[0]}`, { at, deletedAt: at });
		await expect(mark).toHaveCount(0, { timeout: 5000 });
		await seed(server.url, 'goblet', today());
		await expect(mark).toBeVisible({ timeout: 5000 });
	});
});
