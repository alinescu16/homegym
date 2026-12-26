import type { Locator, Page } from '@playwright/test';
import { dayOf } from '../../src/lib/domain/day';
import { expect, test } from './fixtures';
import { box, planItem, planOf, seedEntry, send, swipe } from './helpers';

const TZ = 'Europe/Bucharest';
test.use({ serverEnv: { APP_TZ: TZ } });

const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const width = (page: Page) => page.viewportSize()!.width;
/** Across the page, from its middle; `y` is where nothing has its own drag. */
const across = (
	page: Page,
	share: number,
	{ dy = 0, y = 560, ...how }: Parameters<typeof swipe>[3] & { dy?: number; y?: number } = {}
) => swipe(page, { x: width(page) / 2, y }, dy, { dx: width(page) * share, ...how });
/** As high as the title, on every screen. */
const TITLE = 36;
const steps = (page: Page) => page.evaluate(() => history.length);
/** Nothing of the swipe is left. */
const expectAtRest = async (page: Page) => {
	await page.waitForFunction(() =>
		[...document.querySelectorAll<HTMLElement>('[data-screen], [data-screen-content] > *')].every(
			({ style }) => !style.transform
		)
	);
	await expect(page.locator('html')).not.toHaveAttribute('data-transition');
};

test('to the next screen and back, through all of them, as a tap does', async ({ page }) => {
	await open(page, '/setari');
	await open(page, '/');
	const before = await steps(page);
	const names = ['Exerciții', 'Progres', 'Setări'];
	for (const [i, name] of names.entries()) {
		await across(page, -0.4, { y: TITLE });
		await expect(title(page)).toHaveText(name);
		await expect(
			page.getByRole('navigation', { name: 'Principal' }).locator('[aria-current=page]')
		).toHaveText(name);
		expect(await steps(page)).toBe(before + i + 1);
		await expectAtRest(page);
	}
	for (const name of ['Progres', 'Exerciții', 'Azi']) {
		await across(page, 0.4, { y: TITLE });
		await expect(title(page)).toHaveText(name);
		await expectAtRest(page);
	}
	await page.goBack();
	await expect(title(page)).toHaveText('Exerciții');
});

test('a quick flick is enough; a little, down or at the edge is not', async ({ page }) => {
	await open(page, '/exercitii');
	for (const [share, how] of [
		[-0.2, {}],
		[0.2, {}],
		[-0.3, { dy: -260 }],
		[-0.25, { dy: -100 }]
	] as const) {
		await across(page, share, how);
		await expectAtRest(page);
		await expect(page).toHaveURL('/exercitii');
	}
	const w = width(page);
	await swipe(page, { x: 12, y: 560 }, 0, { dx: w * 0.5 });
	await swipe(page, { x: w - 12, y: 560 }, 0, { dx: -w * 0.5 });
	await expectAtRest(page);
	await expect(page).toHaveURL('/exercitii');
	expect(await page.evaluate(() => scrollX)).toBe(0);

	await across(page, -0.2, { steps: 4, holdMs: 0 });
	await expect(page).toHaveURL('/progres');
});

test('the page follows the finger, the tabs and "+" stay; the ends only give', async ({ page }) => {
	await open(page, '/');
	const plus = page.getByRole('link', { name: 'Adaugă exercițiu' });
	const cdp = await page.context().newCDPSession(page);
	const touch = (type: 'touchStart' | 'touchMove', x: number) =>
		cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y: 560 }] });
	const lift = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	const [heading, button] = [await box(title(page)), await box(plus)];
	const middle = width(page) / 2;
	const moved = async () => (await box(title(page))).x - heading.x;

	await touch('touchStart', middle);
	for (const x of [20, 60, 100]) await touch('touchMove', middle - x);
	await expect.poll(moved).toBeCloseTo(-100, 0);
	expect(await box(plus)).toEqual(button);
	for (const x of [0, 60, 100]) await touch('touchMove', middle + x);
	await expect.poll(moved).toBeCloseTo(20, 0);
	await page.waitForTimeout(100);
	await lift();
	await expectAtRest(page);
	expect(await moved()).toBe(0);

	await across(page, 0.45);
	await expectAtRest(page);
	await expect(page).toHaveURL('/');
	await open(page, '/setari');
	await across(page, -0.45);
	await expectAtRest(page);
	await expect(page).toHaveURL('/setari');
});

test.describe('the screens beside', () => {
	const beside = (page: Page) => page.locator('[data-screen][inert]');
	const screen = (page: Page, href: string) => page.locator(`[data-screen="${href}"]`);

	test('are there before the finger, still, and are the ones that stay', async ({ page }) => {
		await open(page, '/progres');
		await expect(beside(page)).toHaveCount(2);
		await expect(screen(page, '/exercitii').locator('li a')).not.toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Exerciții', level: 1 })).toHaveCount(0);
		await expect(page).toHaveTitle(/^Progres/);
		await screen(page, '/exercitii').evaluate((node) => (node.dataset.same = 'yes'));

		const cdp = await page.context().newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove', x: number) =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y: TITLE }] });
		const middle = width(page) / 2;
		await touch('touchStart', middle);
		for (const x of [20, 60, 120]) await touch('touchMove', middle + x);
		const right = async () => {
			const { x, width: w } = await box(screen(page, '/exercitii'));
			return x + w - (await box(page.getByRole('main'))).x;
		};
		await expect.poll(right).toBeCloseTo(120, 0);
		await page.waitForTimeout(600);
		await expect(beside(page).locator('video')).toHaveCount(0);
		for (const x of [170, 220]) await touch('touchMove', middle + x);
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await expect(title(page)).toHaveText('Exerciții');
		await expect(page).toHaveTitle(/^Exerciții/);
		await expect(screen(page, '/exercitii')).toHaveAttribute('data-same', 'yes');
		await expectAtRest(page);
		await expect(beside(page)).toHaveCount(2);
	});

	test('follow what changes meanwhile', async ({ page, server }) => {
		await open(page, '/exercitii');
		const rows = screen(page, '/').locator('[data-id]');
		await expect(beside(page)).toHaveCount(2);
		await expect(rows).toHaveCount(0);
		const items = [planItem('curl'), planItem('plank')];
		const plan = planOf(dayOf(Date.now(), TZ), items);
		await send(server.url, 'PUT', `/api/plans/${crypto.randomUUID()}`, plan);
		await expect(rows).toHaveCount(2);
		await across(page, 0.4, { y: TITLE });
		await expect(title(page)).toHaveText('Azi');
		await expect(page.getByRole('main').locator('[data-id]')).toHaveCount(2);
	});
});

test('a card that the finger moved does not open', async ({ page }) => {
	await open(page, '/exercitii');
	const card = page.getByRole('main').locator('li a').first();
	const { x, y, height } = await box(card);
	await swipe(page, { x: x + 40, y: y + height / 2 }, 0, { dx: 60 });
	await expectAtRest(page);
	await expect(page).toHaveURL('/exercitii');
	await card.tap();
	await expect(page).toHaveURL(/exercitii\/./);
});

test('what has its own drag keeps it, and so does an open sheet', async ({ page, server }) => {
	const day = dayOf(Date.now(), TZ);
	const items = ['curl', 'plank'].map((id) => planItem(id));
	await send(server.url, 'PUT', `/api/plans/${crypto.randomUUID()}`, planOf(day, items));
	for (const ago of [2, 1]) {
		const startedAt = Date.now() - ago * 60_000;
		const sets = [{ startedAt, stoppedAt: startedAt + 20_000, reps: 9, weightG: 20_000 }];
		await seedEntry(server.url, { exerciseId: 'curl', startedAt, sets, finished: true });
	}
	const from = async (on: Locator) => {
		await on.scrollIntoViewIfNeeded();
		const { x, y, width: w, height } = await box(on);
		await swipe(page, { x: x + w * 0.7, y: y + height / 2 }, 0, { dx: -width(page) * 0.35 });
		await page.waitForTimeout(400);
	};
	await open(page, '/');
	for (const on of [
		page.getByRole('region', { name: 'Calendar' }).getByRole('list'),
		page.locator('[data-body] canvas')
	]) {
		await from(on);
		await expect(page).toHaveURL('/');
	}
	const rows = page.getByRole('main').locator('[data-id]');
	await expect(rows).toHaveCount(2);
	await from(rows.nth(1));
	await expect(rows).toHaveCount(1);
	await expect(page).toHaveURL('/');

	await open(page, '/exercitii');
	await page.getByRole('button', { name: /^Filtre/ }).tap();
	await expect(page.getByRole('dialog')).toBeVisible();
	await swipe(page, { x: width(page) / 2, y: 60 }, 0, { dx: -width(page) * 0.4 });
	await expect(page).toHaveURL('/exercitii');
});

test.describe('a screen one comes back to', () => {
	const tab = (page: Page, name: string) =>
		page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name });
	const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));
	const daysAgo = (days: number) => dayOf(Date.now() - days * 86_400_000, TZ);

	test('has its filters and its place, until its tab is tapped again', async ({ page }) => {
		await open(page, '/exercitii?nivel=1');
		const found = page.locator('[data-screen]:not([inert]) li a');
		const count = await found.count();
		await page.evaluate(() => scrollTo(0, 300));
		await expect.poll(() => scrolled(page)).toBe(300);
		await tab(page, 'Setări').tap();
		await expect(title(page)).toHaveText('Setări');
		expect(await scrolled(page)).toBe(0);
		await expectAtRest(page);
		await tab(page, 'Exerciții').tap();
		await expect(page).toHaveURL('/exercitii?nivel=1');
		await expect.poll(() => scrolled(page)).toBe(300);
		await expect(found).toHaveCount(count);
		await expectAtRest(page);

		await across(page, -0.4, { y: 300 });
		await expect(title(page)).toHaveText('Progres');
		await expectAtRest(page);
		await across(page, 0.4, { y: TITLE });
		await expect(page).toHaveURL('/exercitii?nivel=1');
		await expect.poll(() => scrolled(page)).toBe(300);
		await expectAtRest(page);

		await tab(page, 'Exerciții').tap();
		await expect(page).toHaveURL('/exercitii');
		await expect.poll(() => scrolled(page)).toBe(0);
		await tab(page, 'Azi').tap();
		await expect(title(page)).toHaveText('Azi');
		await expect(tab(page, 'Exerciții')).toHaveAttribute('href', '/exercitii');
	});

	test('has its day, each its own, but not after a reload or midnight', async ({ page }) => {
		const [before, earlier] = [daysAgo(1), daysAgo(2)];
		await page.clock.install();
		await open(page, `/?zi=${before}`);
		await tab(page, 'Progres').tap();
		await expect(page).toHaveURL('/progres');
		await open(page, `/progres?zi=${earlier}`);
		await expect(tab(page, 'Azi')).toHaveAttribute('href', '/');

		await tab(page, 'Setări').tap();
		await expect(title(page)).toHaveText('Setări');
		await expect(tab(page, 'Progres')).toHaveAttribute('href', `/progres?zi=${earlier}`);
		await tab(page, 'Progres').tap();
		await expect(page).toHaveURL(`/progres?zi=${earlier}`);
		await expect(page.getByRole('main').locator('h1 + p time')).toHaveAttribute(
			'datetime',
			earlier
		);
		await tab(page, 'Setări').tap();
		await expect(title(page)).toHaveText('Setări');
		await page.clock.fastForward('24:00:00');
		await expect(tab(page, 'Progres')).toHaveAttribute('href', '/progres');
	});
});

test('not on the pages below, where something may be lost', async ({ page }) => {
	for (const path of ['/exercitii/goblet', '/plan', '/adauga', '/setari/discuri']) {
		await open(page, path);
		await across(page, -0.45);
		await across(page, 0.45);
		await expectAtRest(page);
		await expect(page).toHaveURL(path);
	}
});

test('while the server is away too', async ({ page, server }) => {
	await open(page, '/');
	await page.waitForTimeout(1000);
	await server.stop();
	await across(page, -0.4);
	await expect(page).toHaveURL('/exercitii');
	await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
	await expectAtRest(page);
});

test('a mouse selects text and changes nothing', async ({ page }) => {
	await open(page, '/');
	await page.mouse.move(width(page) / 2, 560);
	await page.mouse.down();
	await page.mouse.move(width(page) / 2 - 200, 560, { steps: 8 });
	await page.mouse.up();
	await expect(page).toHaveURL('/');
	await expectAtRest(page);
});

test.describe('reduced motion', () => {
	test.use({ contextOptions: { reducedMotion: 'reduce' } });

	test('changes without moving', async ({ page }) => {
		await open(page, '/');
		await page.evaluate(() => {
			new MutationObserver((all) => {
				const isMoved = ({ target }: MutationRecord) =>
					target instanceof HTMLElement &&
					(target.dataset.transition ||
						(target.closest('[data-screen]') && target.style.transform));
				if (all.some(isMoved)) document.body.dataset.moved = 'yes';
			}).observe(document.documentElement, {
				attributeFilter: ['style', 'data-transition'],
				subtree: true
			});
		});
		await across(page, -0.4);
		await expect(title(page)).toHaveText('Exerciții');
		await expect(page.locator('body')).not.toHaveAttribute('data-moved');
	});
});

test('the 3D body is neither made nor drawn while a finger moves the screens', async ({
	page,
	server
}) => {
	const startedAt = Date.now() - 60_000;
	const sets = [{ reps: 8 }, { reps: 8 }];
	await seedEntry(server.url, { exerciseId: 'curl', startedAt, sets, finished: true });
	await page.addInitScript(() => {
		const calls: boolean[] = [];
		Object.assign(window, { calls });
		const gl = WebGL2RenderingContext.prototype as unknown as Record<
			string,
			(...given: unknown[]) => unknown
		>;
		for (const name of ['drawElements', 'linkProgram', 'compileShader', 'bufferData']) {
			const own = gl[name];
			gl[name] = function (...given) {
				const beside = document.querySelector<HTMLElement>('[data-side]');
				calls.push(
					!!beside && (beside.style.transform !== '' || beside.getAnimations().length > 0)
				);
				return own.apply(this, given);
			};
		}
	});
	await page.goto('/exercitii');
	await page.locator('[data-side="after"]').waitFor({ state: 'attached' });
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
	// Slowly, over all the time that it takes to make it.
	await across(page, -0.45, { y: TITLE, steps: 60, holdMs: 500 });
	await expect(page).toHaveURL('/progres');
	await expect(page.locator('[data-screen]:not([inert]) [data-body] circle').first()).toBeVisible({
		timeout: 20_000
	});
	const calls = () => page.evaluate(() => (window as unknown as { calls: boolean[] }).calls);
	await expect.poll(async () => (await calls()).length).toBeGreaterThan(5);
	expect((await calls()).filter((isMoving) => isMoving)).toEqual([]);
});
