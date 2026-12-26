import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { box, pressMain, readLog, seedEntry } from './helpers';

const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });
const tab = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const card = (page: Page, name: string) => page.getByRole('main').getByRole('link', { name });

declare global {
	interface Window {
		kinds: string[];
	}
}

/** Every transition that begins from now on. */
async function record(page: Page): Promise<() => Promise<string[]>> {
	await page.evaluate(() => {
		window.kinds = [];
		new MutationObserver(() => {
			const kind = document.documentElement.dataset.transition;
			if (kind) window.kinds.push(kind);
		}).observe(document.documentElement, { attributeFilter: ['data-transition'] });
	});
	return () => page.evaluate(() => window.kinds);
}

/** Long enough to do something meanwhile. */
const slowDown = (page: Page) =>
	page.addStyleTag({
		content: ':root[data-transition] { --page-time: 4s !important; }'
	});
const isMoving = (page: Page) =>
	page.evaluate(() => document.documentElement.dataset.transition !== undefined);

test('tabs and deeper pages slide, and back the other way', async ({ page }) => {
	await open(page, '/');
	const kinds = await record(page);
	await tab(page, 'Exerciții').tap();
	await expect(heading(page)).toHaveText('Exerciții');
	await expect.poll(kinds).toEqual(['forward']);
	await card(page, 'Landmine goblet squat').tap();
	await expect(heading(page)).toHaveText('Landmine goblet squat');
	await expect.poll(kinds).toEqual(['forward', 'forward']);
	await page.goBack();
	await expect(heading(page)).toHaveText('Exerciții');
	await expect.poll(kinds).toEqual(['forward', 'forward', 'back']);
	await expect.poll(() => isMoving(page)).toBe(false);

	// Typing changes the address, not the page.
	await page.getByRole('searchbox').fill('squat');
	await expect(page).toHaveURL('/exercitii?q=squat');
	expect(await kinds()).toHaveLength(3);
});

test('lasts 180 to 220 ms, and the tabs stay still', async ({ page }) => {
	await open(page, '/exercitii');
	// Written down at the first frame in which something moves.
	await page.evaluate(() => {
		const look = () => {
			const all = document
				.getAnimations()
				.map(({ effect }) => effect as KeyframeEffect)
				.filter(({ pseudoElement }) => pseudoElement?.startsWith('::view-transition'));
			if (!all.length) return requestAnimationFrame(look);
			document.body.dataset.seen = JSON.stringify(
				all.map((effect) => [effect.pseudoElement, effect.getTiming().duration])
			);
		};
		look();
	});
	await card(page, 'Landmine goblet squat').tap();
	await expect(page.locator('body')).toHaveAttribute('data-seen', /root/);
	const seen = JSON.parse((await page.locator('body').getAttribute('data-seen'))!) as [
		string,
		number
	][];
	expect(seen.map(([name]) => name).sort()).toEqual([
		'::view-transition-new(root)',
		'::view-transition-old(root)'
	]);
	for (const [, duration] of seen) {
		expect(duration).toBeGreaterThanOrEqual(180);
		expect(duration).toBeLessThanOrEqual(220);
	}
});

/** A finger on the middle of it, wherever Chrome then sends the tap. */
async function touch(page: Page, target: Locator): Promise<void> {
	await expect(target).toBeAttached();
	expect(await isMoving(page)).toBe(true);
	const { x, y, width, height } = await box(target);
	await page.touchscreen.tap(x + width / 2, y + height / 2);
}

test('a tap while the page still moves counts, once', async ({ page, server }) => {
	const startedAt = Date.now() - 60_000;
	const { id } = await seedEntry(server.url, {
		exerciseId: 'pushup',
		startedAt,
		sets: [{ startedAt, stoppedAt: startedAt + 20_000, reps: 9 }]
	});
	await open(page, '/');
	await slowDown(page);
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	await page
		.getByRole('main')
		.getByRole('link', { name: /^Continuă/ })
		.tap();
	await touch(page, button('Start'));
	await expect(button('Stop')).toBeVisible();
	expect(await isMoving(page)).toBe(false);
	await expect.poll(async () => (await readLog(server.url, id))?.sets.length).toBe(2);
	await pressMain(page, 'Stop');
	await expect(button('Start')).toBeVisible();

	// The parts that stay still, a link and a field.
	await page.getByRole('link', { name: 'Înapoi' }).tap();
	await expect(heading(page)).toHaveText('Azi');
	await touch(page, tab(page, 'Setări'));
	await expect(heading(page)).toHaveText('Setări');
	await touch(page, tab(page, 'Azi'));
	await expect(heading(page)).toHaveText('Azi');
	await touch(page, page.getByRole('link', { name: 'Adaugă exercițiu' }));
	await expect(heading(page)).toHaveText('Alege un exercițiu');
	await touch(page, page.getByRole('searchbox'));
	await expect(page.getByRole('searchbox')).toBeFocused();
});

test('back, pressed before the page that opens is there, is not overtaken by it', async ({
	page
}) => {
	await page.addInitScript(() => {
		const start = document.startViewTransition.bind(document);
		document.startViewTransition = (change) =>
			start(async () => {
				await new Promise((done) => setTimeout(done, 500));
				await (change as () => Promise<void>)();
			});
	});
	await open(page, '/exercitii');
	await page.getByRole('main').getByRole('link').first().tap();
	await page.waitForURL(/exercitii\/./);
	await page.evaluate(() => history.back());
	await page.waitForURL(/exercitii$/);
	await page.waitForTimeout(1500);
	await expect(heading(page)).toHaveText('Exerciții');
	await tab(page, 'Azi').tap();
	await expect(heading(page)).toHaveText('Azi');
});

test('a slow page is waited for with the old one alive', async ({ page }) => {
	await open(page, '/exercitii/goblet');
	const kinds = await record(page);
	let release = () => {};
	const held = new Promise<void>((done) => (release = done));
	await page.route(/\/setari\/.*__data|\/setari\/__data|\/progres\/__data/, async (route) => {
		await held;
		await route.continue();
	});
	await tab(page, 'Progres').tap();
	await page.waitForTimeout(300);
	expect(await kinds()).toEqual([]);
	await page.getByRole('button', { name: 'Mai multe' }).tap();
	await expect(page.getByRole('menu')).toBeVisible();
	await page.keyboard.press('Escape');
	release();
	await expect(heading(page)).toHaveText('Progres');
	await expect.poll(kinds).toEqual(['fade']);
});

test('a browser that cannot do it just changes the page', async ({ page }) => {
	await page.addInitScript(() => {
		delete (Document.prototype as Partial<Document>).startViewTransition;
	});
	await open(page, '/');
	const kinds = await record(page);
	await tab(page, 'Exerciții').tap();
	await expect(heading(page)).toHaveText('Exerciții');
	expect(await kinds()).toEqual([]);
});

test.describe('reduced motion', () => {
	test.use({ contextOptions: { reducedMotion: 'reduce' } });

	test('nothing moves', async ({ page }) => {
		await open(page, '/');
		const kinds = await record(page);
		await tab(page, 'Exerciții').tap();
		await expect(heading(page)).toHaveText('Exerciții');
		await card(page, 'Landmine goblet squat').tap();
		await pressMain(page, 'Începe');
		await expect(page).toHaveURL(/\/log\//);
		expect(await kinds()).toEqual([]);
	});
});
