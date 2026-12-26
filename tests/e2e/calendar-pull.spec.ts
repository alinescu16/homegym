import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { box, expectAccessible, expectStill, swipe } from './helpers';

const bar = (page: Page) =>
	page.getByRole('button', { name: /^Arată (toată luna|doar săptămâna)$/ });
const calendar = (page: Page) => page.getByRole('region', { name: 'Calendar', exact: true });
const days = (page: Page) => calendar(page).locator('[data-days]');
const middle = async (page: Page) => {
	const { x, y, width, height } = await box(bar(page));
	return { x: x + width / 2, y: y + height / 2 };
};
const expectOpen = (page: Page, isOpen: boolean) =>
	expect(bar(page)).toHaveAttribute('aria-expanded', String(isOpen));

for (const path of ['/', '/progres']) {
	test.describe(path, () => {
		test.beforeEach(async ({ page }) => {
			await page.goto(path, { waitUntil: 'networkidle' });
			await expectOpen(page, false);
		});

		test('pulled down it opens, pushed up it closes, and the page stays', async ({ page }) => {
			const closed = (await box(days(page))).height;
			await swipe(page, await middle(page), 220);
			await expectOpen(page, true);
			await expect(page.getByRole('grid')).toBeVisible();
			await expectStill(page);
			expect((await box(days(page))).height).toBeGreaterThan(closed + 150);
			// Not by the bar alone: from the days too.
			const area = await box(days(page));
			await swipe(page, { x: area.x + area.width / 2, y: area.y + area.height - 60 }, -220);
			await expectOpen(page, false);
			await expect(page.getByRole('grid')).toBeHidden();
			await expectStill(page);
			expect((await box(days(page))).height).toBe(closed);
			expect(await page.evaluate(() => scrollY)).toBe(0);
			await expect(page).toHaveURL(path);
		});

		test('it follows the finger, and a short way goes back', async ({ page }) => {
			const cdp = await page.context().newCDPSession(page);
			const { x, y } = await middle(page);
			const at = (type: 'touchStart' | 'touchMove', down: number) =>
				cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y: y + down }] });
			await at('touchStart', 0);
			for (const down of [15, 30, 45, 60]) {
				await at('touchMove', down);
				await page.waitForTimeout(60);
			}
			const held = (await middle(page)).y - y;
			expect(held).toBeGreaterThan(30);
			expect(held).toBeLessThanOrEqual(60);
			// What is below goes along, and nothing lies over it.
			const next = await box(calendar(page).locator('xpath=following-sibling::*[1]'));
			const own = await box(calendar(page));
			expect(next.y).toBeGreaterThanOrEqual(own.y + own.height);
			await page.waitForTimeout(300);
			await at('touchMove', 60);
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			await expectStill(page);
			await expectOpen(page, false);
			expect(Math.abs((await middle(page)).y - y)).toBeLessThan(1);
		});

		test('by keys, with names and a place for the finger', async ({ page }) => {
			expect((await box(bar(page))).height).toBeGreaterThanOrEqual(44);
			await expect(bar(page)).toHaveAccessibleName('Arată toată luna');
			await bar(page).focus();
			await page.keyboard.press('Enter');
			await expectOpen(page, true);
			await expect(bar(page)).toHaveAccessibleName('Arată doar săptămâna');
			await expect(page.getByRole('grid')).toBeVisible();
			await expectStill(page);
			await expectAccessible(page);
			await page.keyboard.press('Space');
			await expectOpen(page, false);
			await expect(page.getByRole('list', { name: 'Săptămâna' })).toBeVisible();
			await expectAccessible(page);
		});

		test('at once for who wants less motion', async ({ page }) => {
			await page.emulateMedia({ reducedMotion: 'reduce' });
			const heights = page.evaluate(async () => {
				const area = document.querySelector('[data-days]')!;
				const seen = new Set<number>();
				const end = performance.now() + 1000;
				while (performance.now() < end) {
					seen.add(Math.round(area.getBoundingClientRect().height));
					await new Promise(requestAnimationFrame);
				}
				return seen.size;
			});
			await bar(page).tap();
			expect(await heights).toBe(2);
		});
	});
}
