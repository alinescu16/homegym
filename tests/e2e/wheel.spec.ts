import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { box, swipe } from './helpers';

const ROW = 48;

async function open(page: Page) {
	await page.addInitScript(() => {
		const counter = window as unknown as { vibrations: number };
		counter.vibrations = 0;
		Object.defineProperty(navigator, 'vibrate', {
			value: () => {
				counter.vibrations += 1;
				return true;
			}
		});
	});
	await page.goto('/dev/ui', { waitUntil: 'networkidle' });
	return {
		reps: page.getByRole('listbox', { name: 'Repetări' }),
		weight: page.getByRole('listbox', { name: 'Greutate' }),
		repsValue: page.getByTestId('reps-value'),
		weightValue: page.getByTestId('weight-value'),
		repsChanges: page.getByTestId('reps-changes'),
		weightChanges: page.getByTestId('weight-changes')
	};
}

const scrollTop = (wheel: Locator) => wheel.evaluate((element) => element.scrollTop);
const vibrations = (page: Page) =>
	page.evaluate(() => (window as unknown as { vibrations: number }).vibrations);

async function centre(target: Locator) {
	const { x, y, width, height } = await box(target);
	return { x: x + width / 2, y: y + height / 2 };
}

/** The one selected option is `label`, and it stands still in the middle. */
async function expectAt(wheel: Locator, label: string): Promise<void> {
	const selected = wheel.locator('[aria-selected="true"]');
	await expect(selected).toHaveCount(1);
	await expect(selected).toHaveText(label);
	await expect
		.poll(async () => {
			const [a, b] = [await centre(wheel), await centre(selected)];
			return Math.abs(a.y - b.y);
		})
		.toBeLessThan(1.5);
}

/** A finger moves the wheel by whole rows; positive goes further down the list. */
async function flick(page: Page, wheel: Locator, rows: number): Promise<void> {
	const { x, y } = await centre(wheel);
	const way = Math.sign(rows);
	for (let left = Math.abs(rows); left > 0; left -= 4) {
		const distance = Math.min(left, 4) * ROW;
		const before = Math.round((await scrollTop(wheel)) / ROW) * ROW;
		// The first few pixels only tell a scroll from a tap; the snap evens that out.
		await swipe(page, { x, y: y + (way * distance) / 2 }, -way * (distance + 12));
		await expect
			.poll(async () => Math.abs((await scrollTop(wheel)) - (before + way * distance)))
			.toBeLessThan(1);
	}
}

test('opens at the value, silently', async ({ page }) => {
	const { reps, weight, repsChanges, weightChanges } = await open(page);
	expect(await scrollTop(reps)).toBe(12 * ROW);
	await expectAt(reps, '12');
	await expect(weight.locator('[aria-selected="true"]')).toContainText('40 kg');
	await expect(repsChanges).toHaveText('0');
	await expect(weightChanges).toHaveText('0');
	expect(await vibrations(page)).toBe(0);
});

test('stands at the value even before the scripts run', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
	const page = await context.newPage();
	await page.goto('/dev/ui');
	await expectAt(page.getByRole('listbox', { name: 'Repetări' }), '12');
	await context.close();
});

test('shows 5 rows on a tall window and 3 on a short one', async ({ page }) => {
	const { reps } = await open(page);
	await page.setViewportSize({ width: 390, height: 844 });
	expect((await box(reps)).height).toBe(5 * ROW);
	await page.setViewportSize({ width: 390, height: 640 });
	expect((await box(reps)).height).toBe(3 * ROW);
	await expectAt(reps, '12');
	const heights = await reps
		.getByRole('option')
		.evaluateAll((options) => options.map((option) => (option as HTMLElement).offsetHeight));
	expect(new Set(heights)).toEqual(new Set([ROW]));
});

test.describe('touch', () => {
	test('reaches 1, "to failure" and 40', async ({ page }) => {
		const { reps, repsValue } = await open(page);
		await flick(page, reps, -11);
		await expectAt(reps, '1');
		await expect(repsValue).toHaveText('1');
		await flick(page, reps, -1);
		await expectAt(reps, 'to failure');
		await expect(repsValue).toHaveText('failure');
		await flick(page, reps, 40);
		await expectAt(reps, '40');
		await expect(repsValue).toHaveText('40');
	});

	test('a flick stops on a row', async ({ page }) => {
		const { reps, repsValue } = await open(page);
		const { x, y } = await centre(reps);
		await swipe(page, { x, y: y + 80 }, -160, { steps: 6, holdMs: 0 });
		await expect.poll(async () => Number(await repsValue.textContent())).toBeGreaterThanOrEqual(15);
		await expect
			.poll(async () => {
				const before = await scrollTop(reps);
				await page.waitForTimeout(150);
				return before === (await scrollTop(reps));
			})
			.toBe(true);
		await expectAt(reps, (await repsValue.textContent())!);
	});

	test('a tap chooses a visible row', async ({ page }) => {
		const { reps, repsValue } = await open(page);
		const { x, y } = await centre(reps);
		await page.touchscreen.tap(x, y + ROW);
		await expectAt(reps, '13');
		await expect(repsValue).toHaveText('13');
		// Near the row's edge too: no dead gaps between the small numbers.
		await page.touchscreen.tap(x + 40, y + 1.5 * ROW - 3);
		await expectAt(reps, '14');
	});

	test('does not pull the page along, and leaves it an edge to scroll by', async ({ page }) => {
		const { reps } = await open(page);
		await reps.press('End');
		await expectAt(reps, '40');
		const { x, y } = await centre(reps);
		await swipe(page, { x, y }, -200);
		await expectAt(reps, '40');
		expect(await page.evaluate(() => window.scrollY)).toBe(0);
		await swipe(page, { x: 8, y }, -200);
		if (page.viewportSize()!.width < 768) {
			await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
		}
		await expectAt(reps, '40');
	});
});

test('mouse', async ({ page }) => {
	const { reps, repsValue } = await open(page);
	const { x, y } = await centre(reps);
	await page.mouse.move(x, y);
	await page.mouse.wheel(0, 5 * ROW);
	await expectAt(reps, '17');
	await expect(repsValue).toHaveText('17');

	await page.mouse.down();
	await page.mouse.move(x, y - 2 * ROW, { steps: 8 });
	await page.waitForTimeout(150);
	await page.mouse.up();
	await expectAt(reps, '19');

	await page.mouse.click(x, y - ROW);
	await expectAt(reps, '18');
	await expect(repsValue).toHaveText('18');
});

test('keyboard', async ({ page }) => {
	const { reps, repsValue } = await open(page);
	await page.setViewportSize({ width: page.viewportSize()!.width, height: 844 });
	await reps.getByRole('option', { selected: true }).focus();
	for (const [key, label] of [
		['ArrowDown', '13'],
		['End', '40'],
		['ArrowDown', '40'],
		['Home', 'to failure'],
		['PageDown', '4'],
		['PageUp', 'to failure']
	] as const) {
		await page.keyboard.press(key);
		await expectAt(reps, label);
	}
	await expect(repsValue).toHaveText('failure');
});

test('quick keys and quick taps all count', async ({ page }) => {
	const { reps, repsValue } = await open(page);
	await reps.getByRole('option', { selected: true }).focus();
	for (let press = 0; press < 5; press++) await page.keyboard.press('ArrowUp');
	await expect(repsValue).toHaveText('7');
	await expectAt(reps, '7');

	await page.reload({ waitUntil: 'networkidle' });
	await page.waitForTimeout(1000);
	const { x, y } = await centre(reps);
	for (const pause of [150, 200]) {
		const from = Number(await repsValue.textContent());
		await page.touchscreen.tap(x, y + ROW);
		await page.waitForTimeout(pause);
		await page.touchscreen.tap(x, y + ROW);
		await expectAt(reps, String(from + 2));
		await expect(repsValue).toHaveText(String(from + 2));
	}
});

test('typing a number', async ({ page }) => {
	const { reps, weight, weightValue } = await open(page);
	await reps.getByRole('option', { selected: true }).focus();
	await page.keyboard.press('3');
	await expectAt(reps, '3');
	await page.waitForTimeout(1100);
	await page.keyboard.type('40');
	await expectAt(reps, '40');
	await page.waitForTimeout(1100);
	await page.keyboard.press('4');
	await expectAt(reps, '4');
	await page.waitForTimeout(1100);
	await page.keyboard.press('1');
	await expectAt(reps, '1');
	await page.waitForTimeout(1100);
	await page.keyboard.press('t');
	await expectAt(reps, 'to failure');

	await weight.getByRole('option', { selected: true }).focus();
	await page.keyboard.type('7,5');
	await expect(weightValue).toHaveText('7500');
	await page.keyboard.press('End');
	await expect(weightValue).not.toHaveText('7500');
	await page.waitForTimeout(1100);
	await page.keyboard.type('7.5');
	await expect(weightValue).toHaveText('7500');
});

test('other options keep the value or the nearest lower one, silently', async ({ page }) => {
	const { weight, weightValue, weightChanges } = await open(page);
	const swap = page.getByRole('button', { name: 'Schimbă discurile' });
	await expect(weightValue).toHaveText('40000');
	await swap.click();
	await expect(weightValue).toHaveText('35000');
	await expect(weight.locator('[aria-selected="true"]')).toContainText('35 kg');
	await expect(weight.locator('[aria-selected="true"]')).toHaveCount(1);
	const middle = async () =>
		Math.abs((await centre(weight)).y - (await centre(weight.locator('[aria-selected="true"]'))).y);
	await expect.poll(middle).toBeLessThan(1.5);
	await page.waitForTimeout(400);
	expect(await middle()).toBeLessThan(1.5);
	await swap.click();
	await expect.poll(middle).toBeLessThan(1.5);
	await expect(weightValue).toHaveText('35000');
	await expect(weightChanges).toHaveText('0');
	expect(await vibrations(page)).toBe(0);
});

test('a value set from code right after a scroll is the one that shows', async ({ page }) => {
	const { reps, repsValue, repsChanges } = await open(page);
	const { x, y } = await centre(reps);
	for (const pause of [0, 100, 200]) {
		await swipe(page, { x, y: y + ROW }, -2 * ROW - 12);
		await page.waitForTimeout(pause);
		await expect(repsValue).toHaveText('14');
		await page.getByRole('button', { name: 'Pune 12' }).click();
		await expect(repsValue).toHaveText('12');
		await expectAt(reps, '12');
	}
	await expect(repsChanges).toHaveText('6');
});

test('vibrates once for each change made by the person', async ({ page }) => {
	const { reps, repsChanges } = await open(page);
	await reps.getByRole('option', { selected: true }).focus();
	await page.keyboard.press('ArrowDown');
	await expectAt(reps, '13');
	expect(await vibrations(page)).toBe(1);
	await page.keyboard.press('End');
	await expectAt(reps, '40');
	await page.keyboard.press('End');
	expect(await vibrations(page)).toBe(2);
	const { x, y } = await centre(reps);
	await swipe(page, { x, y: y - ROW }, 2 * ROW + 12);
	await expectAt(reps, '38');
	expect(await vibrations(page)).toBe(4);
	await expect(repsChanges).toHaveText('4');

	await page.getByRole('button', { name: 'Pune 12' }).click();
	await expectAt(reps, '12');
	expect(await vibrations(page)).toBe(4);
	await expect(repsChanges).toHaveText('4');
});

test('is a named listbox that passes axe', async ({ page }) => {
	const { reps } = await open(page);
	await expect(page.getByText('Repetări', { exact: true })).toBeVisible();
	await expect(reps.locator('[aria-selected="true"]')).toHaveCount(1);
	expect((await new AxeBuilder({ page }).include('.wheel').analyze()).violations).toEqual([]);
	await reps.getByRole('option', { selected: true }).focus();
	await page.keyboard.press('ArrowDown');
	await expectAt(reps, '13');
	await expect(page.locator('.wheel').first()).toHaveCSS('outline-style', 'solid');
});

test('jumps when motion is reduced', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const { reps } = await open(page);
	await reps.getByRole('option', { selected: true }).focus();
	await page.keyboard.press('End');
	await page.waitForTimeout(100);
	expect(await scrollTop(reps)).toBe(40 * ROW);
});

test('two side by side leave the page 24 px on each side', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	const { reps, weight } = await open(page);
	const [left, right] = [await box(reps), await box(weight)];
	expect(left.y).toBe(right.y);
	expect(left.x).toBeGreaterThanOrEqual(24);
	expect(right.x + right.width).toBeLessThanOrEqual(336);
	// Nothing is cut off, not even the widest label at full size.
	for (const wheel of [reps, weight]) {
		expect(await wheel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
	}
});
