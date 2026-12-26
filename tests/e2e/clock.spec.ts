import { expect, test, type Page } from '@playwright/test';
import { box } from './helpers';

const START = new Date('2026-12-25T18:00:00Z');

/** With the clock standing still, so every second is ours. */
async function open(page: Page): Promise<void> {
	await page.clock.install({ time: START });
	await page.clock.pauseAt(new Date(START.getTime() + 1000));
	await page.goto('/dev/ui', { waitUntil: 'networkidle' });
}

test.describe('Clock', () => {
	test('counts from the start, with a word', async ({ page }) => {
		await open(page);
		const set = page.getByTestId('clock').getByRole('timer', { name: 'Set' });
		await expect(set).toContainText('0:35');
		await expect(set).toContainText('Set');
		await page.clock.runFor(1000);
		await expect(set).toContainText('0:36');

		const rest = page.getByTestId('clock').getByRole('timer', { name: 'Pauză' });
		await expect(rest).toContainText('Pauză');
		const colour = (name: string) =>
			page.getByText(name, { exact: true }).evaluate((e) => getComputedStyle(e).color);
		expect(await rest.evaluate((e) => getComputedStyle(e).color)).toBe(await colour('rest'));
		for (const clock of [set, rest]) {
			expect(await clock.evaluate((e) => e.outerHTML)).not.toContain('aria-live');
		}
	});

	test('is right at once after the screen was off, and never below zero', async ({ page }) => {
		await open(page);
		const set = page.getByTestId('clock').getByRole('timer', { name: 'Set' });
		await expect(set).toContainText('0:35');
		const wake = async (time: number) => {
			await page.clock.setSystemTime(time);
			await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		};
		const now = await page.evaluate(() => Date.now());
		await wake(now + 600_000);
		await expect(set).toContainText('10:35', { timeout: 200 });
		await wake(now - 600_000);
		await expect(set).toContainText('0:00', { timeout: 200 });
	});

	test('has big digits that do not dance', async ({ page }) => {
		await open(page);
		const digits = page
			.getByTestId('clock')
			.getByRole('timer', { name: 'Set' })
			.locator('[data-slot="clock-time"]');
		await expect(digits).toHaveCSS('font-size', '56px');
		await page.clock.runFor(13_000);
		await expect(digits).toHaveText('0:48');
		const { width } = await box(digits);
		await page.clock.runFor(23_000);
		await expect(digits).toHaveText('1:11');
		expect((await box(digits)).width).toBe(width);
	});
});

test.describe('ActionButton', () => {
	async function openButton(page: Page) {
		await open(page);
		return {
			button: page.getByTestId('action-button').getByRole('button'),
			presses: page.getByTestId('action-button-value')
		};
	}

	test('takes a double press as one, for 700 ms', async ({ page }) => {
		const { button, presses } = await openButton(page);
		await expect(button).toHaveText('Start');
		await button.dblclick();
		await expect(presses).toHaveText('1');
		await expect(button).toHaveText('Stop');
		await page.clock.runFor(600);
		await button.click();
		await expect(presses).toHaveText('1');
		await page.clock.runFor(101);
		await button.click();
		await expect(presses).toHaveText('2');
		await expect(button).toHaveText('Start');
	});

	test('the same with Enter', async ({ page }) => {
		const { button, presses } = await openButton(page);
		await button.press('Enter');
		await button.press('Enter');
		await expect(presses).toHaveText('1');
		await page.clock.runFor(600);
		await button.press('Enter');
		await expect(presses).toHaveText('1');
		await page.clock.runFor(101);
		await button.press('Enter');
		await expect(presses).toHaveText('2');
	});

	test('Enter held down is one press', async ({ page }) => {
		const { button, presses } = await openButton(page);
		await button.focus();
		await page.keyboard.down('Enter');
		await page.clock.runFor(1000);
		await page.keyboard.down('Enter');
		await expect(presses).toHaveText('1');
		await page.keyboard.up('Enter');
	});

	test('waits after a change from outside', async ({ page }) => {
		const { button, presses } = await openButton(page);
		await page.getByRole('button', { name: 'Schimbă din afară' }).click();
		await expect(button).toHaveText('Stop');
		await button.click();
		await expect(presses).toHaveText('0');
		await page.clock.runFor(701);
		await button.click();
		await expect(presses).toHaveText('1');
	});

	test('is big and never looks disabled', async ({ page }) => {
		const { button } = await openButton(page);
		expect((await box(button)).height).toBeGreaterThanOrEqual(56);
		await button.click();
		await expect(button).toHaveText('Stop');
		expect(await button.getAttribute('disabled')).toBeNull();
		expect(await button.getAttribute('aria-disabled')).toBeNull();
	});
});
