import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { box, seedEntry, swipe } from './helpers';

/** What the screen really shows where the title is: the page may say it's there and not draw it. */
async function expectDrawn(page: Page, name: string): Promise<void> {
	const title = page.getByRole('heading', { level: 1, name });
	await expect(title).toBeVisible();
	const { x, y, width, height } = await box(title);
	const clip = { x, y, width, height };
	const colours = async () => {
		const picture = (await page.screenshot({ clip })).toString('base64');
		return page.evaluate(async (data) => {
			const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
			const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
			const canvas = new OffscreenCanvas(image.width, image.height);
			const context = canvas.getContext('2d')!;
			context.drawImage(image, 0, 0);
			const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
			let light = 0;
			for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 200) light++;
			return light;
		}, picture);
	};
	await expect.poll(colours, { message: `${name} is drawn` }).toBeGreaterThan(50);
}

const ORDER = ['Azi', 'Exerciții', 'Progres', 'Setări'];

test('after any change of the screen its text is drawn', async ({ page, server }) => {
	test.setTimeout(180_000);
	const startedAt = Date.now() - 60_000;
	const sets = [{ reps: 8 }, { reps: 8 }];
	await seedEntry(server.url, { exerciseId: 'curl', startedAt, sets, finished: true });
	const width = page.viewportSize()!.width;
	const to = async (way: number, how = {}) => {
		await expect(page.locator('html')).not.toHaveAttribute('data-transition');
		await swipe(page, { x: width / 2, y: 36 }, 0, { dx: way * width * 0.4, ...how });
	};
	const tab = (name: string) =>
		page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name });

	await page.goto('/', { waitUntil: 'networkidle' });
	for (const wait of [0, 2500]) {
		for (const name of ORDER.slice(1)) {
			await page.waitForTimeout(wait);
			await to(-1);
			await expectDrawn(page, name);
		}
		for (const name of ORDER.slice(0, 3).reverse()) {
			await page.waitForTimeout(wait);
			await to(1);
			await expectDrawn(page, name);
		}
	}
	// A second one before the first is over, a tap in between, and back.
	await to(-1, { steps: 4, holdMs: 0 });
	await to(-1, { steps: 4, holdMs: 0 });
	await page.waitForTimeout(1500);
	await expectDrawn(page, (await page.getByRole('heading', { level: 1 }).textContent())!.trim());
	await tab('Azi').tap();
	await expectDrawn(page, 'Azi');
	await to(-1);
	await tab('Progres').tap();
	await expectDrawn(page, 'Progres');
	await page.goBack();
	await expectDrawn(page, 'Exerciții');
	// By the tabs in every order, with the others ready.
	for (const name of 'Azi Progres Azi Setări Progres Exerciții Setări Azi Exerciții Azi'.split(
		' '
	)) {
		await page.waitForTimeout(1500);
		await tab(name).tap();
		await expectDrawn(page, name);
	}
	await tab('Exerciții').tap();
	await expectDrawn(page, 'Exerciții');
	// Not far enough: it stays.
	await page.waitForTimeout(2500);
	await swipe(page, { x: width / 2, y: 36 }, 0, { dx: -width * 0.15 });
	await expectDrawn(page, 'Exerciții');
	await page.reload();
	await expectDrawn(page, 'Exerciții');
});

test('what is pressed right after a swipe wins over it', async ({ page }) => {
	test.setTimeout(120_000);
	const width = page.viewportSize()!.width;
	const tabs = page.getByRole('navigation', { name: 'Principal' });
	for (const wait of [0, 40, 80, 150, 300]) {
		await page.goto('/', { waitUntil: 'networkidle' });
		await page.locator('[data-side="after"]').waitFor({ state: 'attached' });
		await swipe(page, { x: width / 2, y: 36 }, 0, { dx: -width * 0.4, holdMs: 0 });
		await page.waitForTimeout(wait);
		await tabs.getByRole('link', { name: 'Progres' }).click({ force: true, noWaitAfter: true });
		await page.waitForTimeout(1500);
		await expect(page).toHaveURL('/progres');
		await expectDrawn(page, 'Progres');

		await swipe(page, { x: width / 2, y: 36 }, 0, { dx: width * 0.4, holdMs: 0 });
		await page.waitForTimeout(wait);
		await page.evaluate(() => history.back());
		await page.waitForTimeout(1500);
		const { pathname } = new URL(page.url());
		await expectDrawn(
			page,
			{ '/': 'Azi', '/exercitii': 'Exerciții', '/progres': 'Progres' }[pathname]!
		);
	}
});

test('a swipe that is broken off or follows at once leaves a whole screen', async ({ page }) => {
	test.setTimeout(120_000);
	const width = page.viewportSize()!.width;
	const y = 36;
	const ready = page.locator('[data-side="after"]');
	await page.goto('/', { waitUntil: 'networkidle' });
	await ready.waitFor({ state: 'attached' });
	const cdp = await page.context().newCDPSession(page);
	const touch = (type: 'touchStart' | 'touchMove' | 'touchCancel' | 'touchEnd', x?: number) =>
		cdp.send('Input.dispatchTouchEvent', {
			type,
			touchPoints: x === undefined ? [] : [{ x, y }]
		});
	const moved = () =>
		page
			.locator('[data-screen]')
			.evaluateAll((all) =>
				all.some(
					(one) =>
						(one as HTMLElement).style.transform !== '' ||
						[...one.querySelectorAll<HTMLElement>('[data-screen-content] > *')].some(
							({ style }) => style.transform !== ''
						)
				)
			);

	// Taken away by the browser.
	await touch('touchStart', width * 0.7);
	for (const part of [0.65, 0.55, 0.4, 0.3]) await touch('touchMove', width * part);
	await touch('touchCancel');
	await expect.poll(moved).toBe(false);
	await expectDrawn(page, 'Azi');

	// The app goes to the background with the finger still down.
	await touch('touchStart', width * 0.7);
	for (const part of [0.65, 0.55, 0.4]) await touch('touchMove', width * part);
	await expect.poll(moved).toBe(true);
	await page.evaluate(() => {
		Object.defineProperty(document, 'hidden', { value: true, configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
		Reflect.deleteProperty(document, 'hidden');
	});
	await expect.poll(moved).toBe(false);
	await touch('touchCancel');
	await expectDrawn(page, 'Azi');

	// One after another, faster than the screens come to rest.
	await page.waitForTimeout(1000);
	for (let i = 0; i < 6; i++) {
		await swipe(page, { x: width / 2, y }, 0, {
			dx: width * 0.35 * (i < 3 ? -1 : 1),
			steps: 5,
			holdMs: 0
		});
	}
	await expect.poll(moved).toBe(false);
	await page.waitForTimeout(500);
	const { pathname } = new URL(page.url());
	const names: Record<string, string> = {
		'/': 'Azi',
		'/exercitii': 'Exerciții',
		'/progres': 'Progres',
		'/setari': 'Setări'
	};
	await expectDrawn(page, names[pathname]);
});

test('"Planifică o sesiune" takes the width that "Sugestii" leaves, on wide screens up to 300 px', async ({
	page
}) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const plan = page.getByRole('link', { name: 'Planifică o sesiune' });
	const advice = page.getByRole('link', { name: 'Sugestii pentru azi' });
	for (const width of [360, 767, 820, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		const [left, right, row] = [await box(advice), await box(plan), await box(plan.locator('..'))];
		expect(right.y).toBe(left.y);
		expect(right.height).toBe(left.height);
		if (width < 768) expect(right.x + right.width).toBeCloseTo(row.x + row.width, 0);
		else expect(right.width).toBeCloseTo(Math.min(300, row.x + row.width - right.x), 0);
		expect(right.x - left.x - left.width).toBeCloseTo(12, 0);
	}
	// Too narrow for both: each on a row of its own, whole.
	await page.setViewportSize({ width: 320, height: 800 });
	await page.addStyleTag({ content: 'html { font-size: 24px }' });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	expect((await box(plan)).height).toBe((await box(advice)).height);
});
