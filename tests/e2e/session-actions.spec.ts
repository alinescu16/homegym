import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { dayOf } from '../../src/lib/domain/day';
import type { PlanItem } from '../../src/lib/domain/plan';
import { expect, test } from './fixtures';
import {
	box,
	eveningTz,
	expectAccessible,
	expectNoSidewaysScroll,
	expectStill,
	planItem,
	planOf,
	readPlanIds,
	seedEntry,
	send,
	swipe,
	type Server
} from './helpers';

test.setTimeout(60_000);
const APP_TZ = eveningTz();
test.use({ serverEnv: { APP_TZ } });

const button = (scope: Page | Locator, name: string | RegExp) =>
	scope.getByRole('button', { name, exact: true });
const planRows = (page: Page) =>
	page.getByRole('list', { name: 'Exerciții', exact: true }).locator(':scope > li');
const homeRows = (page: Page) =>
	page.getByRole('list', { name: 'Exercițiile sesiunii' }).locator(':scope > li');
const card = (page: Page) => page.getByRole('link', { name: /^Sesiunea de azi/ });
const toast = (page: Page) => page.getByRole('region', { name: 'Notificări' });
const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });
const names = (rows: Locator) =>
	rows.evaluateAll((all) => all.map((row) => row.querySelector('[lang=en]')!.textContent.trim()));

const PUSHUP = 'Push-up';
const CURL = 'Z bar curl';
const PLANK = 'Forearm plank';
const three = () => [planItem('fullpushup'), planItem('curl'), planItem('plank')];

async function seedPlan(server: Server, items: PlanItem[], id: string = randomUUID()) {
	const body = planOf(dayOf(Date.now(), APP_TZ), items);
	expect((await send(server.url, 'PUT', `/api/plans/${id}`, body)).status).toBe(200);
	return id;
}
const stored = (server: Server) => readPlanIds(server);
const logOne = (server: Server, { id, exerciseId }: PlanItem) =>
	seedEntry(server.url, {
		exerciseId,
		startedAt: Date.now() - 600_000,
		sets: [{ startedAt: Date.now() - 600_000, stoppedAt: Date.now() - 570_000, reps: 5 }],
		finished: true,
		planItemId: id
	});

/** From the middle of something, or from `at` of its width. */
async function drag(
	page: Page,
	on: Locator,
	{
		dx = 0,
		dy = 0,
		at = 0.5,
		...how
	}: { dx?: number; dy?: number; at?: number } & Parameters<typeof swipe>[3]
): Promise<void> {
	await on.scrollIntoViewIfNeeded();
	const { x, y, width, height } = await box(on);
	await swipe(page, { x: x + width * at, y: y + height / 2 }, dy, { dx, ...how });
}

for (const [path, rowsOf] of [
	['/plan', planRows],
	['/', homeRows]
] as const) {
	test.describe(`swiping an exercise on ${path}`, () => {
		test('removes it, either way, and can be undone', async ({ page, server }) => {
			await seedPlan(server, three());
			await open(page, path);
			const rows = rowsOf(page);
			const { width } = await box(rows.nth(1));

			await drag(page, rows.nth(1), { dx: -width * 0.5, at: 0.8 });
			await expect(rows).toHaveCount(2);
			expect(await names(rows)).toEqual([PUSHUP, PLANK]);
			await expect(page.getByRole('dialog')).toHaveCount(0);
			await expect(toast(page)).toContainText(`Am scos ${CURL}.`);
			await expect(toast(page)).not.toContainText('rămân');
			await expect.poll(() => stored(server)).toEqual(['fullpushup', 'plank']);
			await button(page, 'Anulează').tap();
			await expect(rows).toHaveCount(3);
			expect(await names(rows)).toEqual([PUSHUP, CURL, PLANK]);
			await expect.poll(() => stored(server)).toEqual(['fullpushup', 'curl', 'plank']);

			// From the picture's place too, to the right.
			await drag(page, rows.nth(0), { dx: width * 0.5, at: 0.1 });
			await expect(rows).toHaveCount(2);
			await expect.poll(() => stored(server)).toEqual(['curl', 'plank']);
		});

		test('a quick flick removes, a short way or a scroll does not', async ({ page, server }) => {
			await seedPlan(server, three());
			await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
			await open(page, path);
			const rows = rowsOf(page);
			await drag(page, rows.nth(0), { dx: -70 });
			await expect(rows.nth(0).locator('[data-swipe]')).toHaveAttribute('data-swipe', 'still');
			await expect(rows).toHaveCount(3);
			await expect(page.getByRole('dialog')).toHaveCount(0);

			await page.evaluate(() => scrollTo(0, 0));
			const target = rows.nth(0);
			await target.scrollIntoViewIfNeeded();
			const before = await page.evaluate(() => scrollY);
			await drag(page, target, { dy: -120, dx: 10 });
			await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
			await expect(rows).toHaveCount(3);

			await drag(page, rows.nth(0), { dx: -90, steps: 4, holdMs: 0 });
			await expect(rows).toHaveCount(2);
		});

		test('the red with its bin is where the row was', async ({ page, server }) => {
			await seedPlan(server, three());
			await open(page, path);
			const row = rowsOf(page).nth(1);
			const bin = row.locator('svg.lucide-trash-2');
			const { x, y, width, height } = await box(row);
			await page.mouse.move(x + width * 0.6, y + height / 2);
			await page.mouse.down();
			await page.mouse.move(x + width * 0.6 - 60, y + height / 2, { steps: 5 });
			const right = await box(bin);
			expect(right.x).toBeGreaterThan(x + width - 60);
			await expect(bin).not.toHaveAttribute('data-ready');
			await page.mouse.move(x + width * 0.1, y + height / 2, { steps: 5 });
			await expect(bin).toHaveAttribute('data-ready');
			await page.mouse.move(x + width * 0.6 + 60, y + height / 2, { steps: 5 });
			expect((await box(bin)).x).toBeLessThan(x + 60);
			await page.mouse.move(x + width * 0.6 + 10, y + height / 2, { steps: 5 });
			await page.waitForTimeout(150);
			await page.mouse.up();
			await expect(bin).toHaveCount(0);
			await expect(rowsOf(page)).toHaveCount(3);
			await expect(page.getByRole('dialog')).toHaveCount(0);
		});
	});
}

test('what was logged stays, and the toast says so', async ({ page, server }) => {
	const items = three();
	await seedPlan(server, items);
	await logOne(server, items[0]);
	await open(page, '/');
	await drag(page, homeRows(page).nth(0), { dx: -300, at: 0.9 });
	await expect(toast(page)).toContainText(`Am scos ${PUSHUP}. Seturile făcute rămân.`);
	await expect(card(page)).toContainText('0 din 2');
	await expect(page.getByRole('region', { name: 'Făcut azi' })).toContainText(PUSHUP);
});

test.describe('the whole session', () => {
	const planOne = (page: Page) => page.getByRole('link', { name: 'Planifică o sesiune' });

	test('stays when its first row is swiped, which changes the screen', async ({ page, server }) => {
		await seedPlan(server, three());
		await open(page, '/');
		await drag(page, card(page), { dx: -60 });
		await expect(card(page)).toBeVisible();
		await expect(page).toHaveURL('/');
		await drag(page, card(page), { dx: -page.viewportSize()!.width * 0.4, at: 0.8 });
		await expect(page).toHaveURL('/exercitii');
		await expectStill(page);
		await page.goBack();
		await expect(homeRows(page)).toHaveCount(3);
		expect(stored(server)).toHaveLength(3);
		await expectStill(page);
		await button(page, 'Mai multe despre sesiune').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await expect(card(page)).toHaveCount(0);
		await expect(toast(page)).toContainText('Am șters sesiunea.');
		await expect(planOne(page)).toBeVisible();
		await expect.poll(() => stored(server)).toEqual([]);
		await button(page, 'Anulează').tap();
		await expect(homeRows(page)).toHaveCount(3);
		await expect.poll(() => stored(server)).toEqual(['fullpushup', 'curl', 'plank']);
		await expectStill(page);
		await card(page).tap();
		await expect(page).toHaveURL('/plan');
	});

	test('comes back from the page that "Planifică o sesiune" opens too', async ({
		page,
		server
	}) => {
		await seedPlan(server, three());
		await open(page, '/');
		await button(page, 'Mai multe despre sesiune').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await expect.poll(() => stored(server)).toEqual([]);
		await planOne(page).tap();
		await expect(page).toHaveURL('/plan');
		await expect(button(page, /^Planifică sesiunea/)).toBeVisible();
		await button(page, 'Anulează').tap();
		// The message still fades out, but its button is gone at once.
		await expect(button(page, 'Anulează')).toHaveCount(0, { timeout: 100 });
		await expect(planRows(page)).toHaveCount(3);
		await expect.poll(() => stored(server)).toEqual(['fullpushup', 'curl', 'plank']);

		await button(page, 'Mai multe').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await expect(button(page, 'Anulează')).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL('/');
		await page.getByRole('link', { name: 'Exerciții', exact: true }).tap();
		await expect(page).toHaveURL('/exercitii');
		await button(page, 'Anulează').tap();
		await expect.poll(() => stored(server)).toEqual(['fullpushup', 'curl', 'plank']);
	});

	test('goes from the menus, and by its last exercise', async ({ page, server }) => {
		const items = three().slice(0, 2);
		await seedPlan(server, items);
		await logOne(server, items[1]);
		await open(page, '/');
		await button(page, 'Mai multe despre sesiune').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await expect(toast(page)).toContainText('Am șters sesiunea. Seturile făcute rămân.');
		await expect(planOne(page)).toBeVisible();
		await button(page, 'Anulează').tap();

		await expect.poll(() => stored(server)).toHaveLength(2);
		await open(page, '/plan');
		await expect(button(page, /^Planifică sesiunea/)).toHaveCount(0);
		await button(page, 'Mai multe').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await expect(planRows(page)).toHaveCount(0);
		await expect(button(page, /^Planifică sesiunea/)).toBeVisible();
		await expect(button(page, /sesiunea/)).toHaveCount(1);
		await button(page, 'Anulează').tap();
		await expect(planRows(page)).toHaveCount(2);

		await open(page, '/');
		await drag(page, homeRows(page).nth(0), { dx: -300, at: 0.9 });
		await expect(homeRows(page)).toHaveCount(1);
		await drag(page, homeRows(page).nth(0), { dx: -300, at: 0.9 });
		await expect(planOne(page)).toBeVisible();
	});

	test('its exercises on Azi open the drawer, and follow another page', async ({
		page,
		context,
		server
	}) => {
		const ids = ['fullpushup', 'curl', 'plank', 'dip', 'bbrow', 'rdl', 'skull', 'dbsquat'];
		const items = ids.map((id) => planItem(id));
		const id = await seedPlan(server, items);
		await logOne(server, { ...items[0], sets: 1 });
		await open(page, '/');
		await expect(card(page)).toContainText('1 din 8');
		await expect(homeRows(page)).toHaveCount(6);
		expect((await names(homeRows(page)))[0]).toBe(CURL);
		await expect(page.getByRole('link', { name: 'Vezi toate (8)' })).toBeVisible();
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 740 });
		await expectNoSidewaysScroll(page);

		await homeRows(page).nth(0).getByRole('button').first().tap();
		const drawer = page.getByRole('dialog', { name: CURL });
		await button(drawer, 'Crește').tap();
		await expect(drawer.getByRole('link', { name: 'Cum se face' })).toBeVisible();
		await button(drawer, 'Închide').tap();
		await expect(homeRows(page).nth(0)).toContainText('4 ×');

		const second = await context.newPage();
		await open(second, '/plan');
		await expect(planRows(second).nth(1)).toContainText('4 ×');
		await seedPlan(server, items.slice(1, 3), id);
		await expect(homeRows(page)).toHaveCount(2, { timeout: 5000 });
		await expect(planRows(second)).toHaveCount(2, { timeout: 5000 });
	});
});

test.describe('the order', () => {
	const handle = (page: Page, name: string) => button(page, `Mută ${name}`);

	test('by the handle at once, and by a long press', async ({ page, server }) => {
		await seedPlan(server, three());
		await open(page, '/plan');
		const rows = planRows(page);
		const { height } = await box(rows.nth(0));
		const grip = await box(handle(page, PUSHUP));
		expect(Math.min(grip.width, grip.height)).toBeGreaterThanOrEqual(44);

		await drag(page, handle(page, PUSHUP), { dy: height * 1.1 });
		await expect.poll(() => names(rows)).toEqual([CURL, PUSHUP, PLANK]);
		await expect.poll(() => stored(server)).toEqual(['curl', 'fullpushup', 'plank']);
		await expect(page.getByRole('dialog')).toHaveCount(0);

		await drag(page, rows.nth(2), { dy: -height * 2.2, waitMs: 700 });
		await expect.poll(() => names(rows)).toEqual([PLANK, CURL, PUSHUP]);
		await expect.poll(() => stored(server)).toEqual(['plank', 'curl', 'fullpushup']);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL('/plan');

		// Lifted, it goes only up and down.
		await drag(page, rows.nth(1), { dx: -250, at: 0.8, waitMs: 700 });
		await expectStill(page);
		await expect(rows).toHaveCount(3);
		expect(await names(rows)).toEqual([PLANK, CURL, PUSHUP]);
		await rows.nth(1).getByRole('button').first().tap();
		await expect(page.getByRole('dialog', { name: CURL })).toBeVisible();
	});

	test('the page scrolls while a row is held at its end', async ({ page, server }) => {
		const ids = ['fullpushup', 'curl', 'plank', 'dip', 'bbrow', 'rdl', 'skull', 'dbsquat', 'vrow'];
		await seedPlan(
			server,
			ids.map((id) => planItem(id))
		);
		await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 });
		await open(page, '/plan');
		await page.evaluate(() => scrollTo(0, 0));
		const { y } = await box(handle(page, PUSHUP));
		await drag(page, handle(page, PUSHUP), { dy: 520 - y, holdMs: 2500 });
		await expect.poll(() => stored(server)?.at(-1)).toBe('fullpushup');
	});

	test('by a mouse, and the next click is of the row under it', async ({ page, server }) => {
		await seedPlan(server, three());
		await open(page, '/plan');
		const grip = await box(handle(page, PUSHUP));
		const [x, y] = [grip.x + 20, grip.y + 20];
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x, y + 90, { steps: 6 });
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expectStill(page);
		expect(await names(planRows(page))).toEqual([PUSHUP, CURL, PLANK]);
		await planRows(page).nth(1).getByRole('button').first().click();
		await expect(page.getByRole('dialog', { name: CURL })).toBeVisible();
	});

	test('by keys, with the place said', async ({ page, server }) => {
		await seedPlan(server, three());
		await open(page, '/plan');
		await expectAccessible(page);
		await handle(page, PLANK).press('ArrowUp');
		await expect(handle(page, PLANK)).toBeFocused();
		await expect(page.getByRole('status').getByText('al 2-lea din 3')).toHaveCount(1);
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowUp');
		await expect(handle(page, PLANK)).toBeFocused();
		await expect(page.getByText(`${PLANK} e acum primul din 3.`)).toHaveCount(1);
		expect(await names(planRows(page))).toEqual([PLANK, PUSHUP, CURL]);
		await expect.poll(() => stored(server)).toEqual(['plank', 'fullpushup', 'curl']);
	});
});

test('"+" is as amber without exercises, and asking Claude is only an edge', async ({ page }) => {
	const colour = (one: Locator) =>
		one.evaluate((element) => {
			const { backgroundColor, borderColor, color } = getComputedStyle(element);
			return { backgroundColor, borderColor, color };
		});
	await open(page, '/plan');
	const amber = (await colour(page.getByRole('link', { name: 'Adaugă exerciții' })))
		.backgroundColor;
	const ask = button(page, /^Planifică sesiunea/);
	await expect(ask).toHaveText('Planifică');
	expect(await colour(ask)).toEqual({
		backgroundColor: 'rgba(0, 0, 0, 0)',
		borderColor: amber,
		color: amber
	});
	expect((await box(ask)).width).toBeLessThan(200);
	await expect(page.getByText('Alege ce vrei')).toHaveCount(0);
	await expectAccessible(page);
	await open(page, '/');
	const plus = await colour(page.getByRole('link', { name: 'Adaugă exercițiu' }));
	expect(plus.backgroundColor).toBe(amber);
	expect((await colour(page.getByRole('link', { name: 'Sugestii pentru azi' }))).color).toBe(amber);
	const plan = page.getByRole('link', { name: 'Planifică o sesiune' });
	expect(Object.values(await colour(plan))).not.toContain(amber);
	await expect(plan.locator('svg')).toHaveCount(0);
});

test('"+" is the amber one, play is grey with an amber edge above it', async ({ page, server }) => {
	await seedPlan(server, three());
	await open(page, '/plan');
	await expect(button(page, /^Planifică sesiunea/)).toHaveCount(0);
	const plus = page.getByRole('link', { name: 'Adaugă exerciții' });
	const play = button(page, 'Începe sesiunea');
	const look = (one: Locator) =>
		one.evaluate((element) => {
			const { backgroundColor, borderColor, color } = getComputedStyle(element);
			return { backgroundColor, borderColor, color };
		});
	const [added, played] = [await look(plus), await look(play)];
	expect(played.borderColor).toBe(added.backgroundColor);
	expect(played.color).toBe(added.backgroundColor);
	expect(played.backgroundColor).not.toBe(added.backgroundColor);
	const [low, high] = [await box(plus), await box(play)];
	expect([high.width, high.height, high.x]).toEqual([low.width, low.height, low.x]);
	expect(low.y - (high.y + high.height)).toBe(16);
	await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
	const last = await box(button(page, 'Cere părerea lui Claude'));
	expect(last.y + last.height).toBeLessThanOrEqual((await box(play)).y);
	await play.tap();
	await expect(page).toHaveURL(/exercise=fullpushup/);
});

test.describe('the videos', () => {
	/** The same small files under the names of the exercises of a session. */
	const dir = mkdtempSync(join(tmpdir(), 'homegym-media-'));
	const ids = ['fullpushup', 'curl', 'plank', 'dip', 'bbrow', 'rdl', 'skull', 'dbsquat', 'vrow'];
	for (const id of ids) {
		for (const end of ['.jpg', '.mp4', '-s.mp4']) {
			cpSync(resolve(`tests/e2e/media/squat${end}`), join(dir, `${id}${end}`));
		}
	}
	test.use({ serverEnv: { APP_TZ, MEDIA_DIR: dir } });
	test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

	function follow(page: Page) {
		const asked: string[] = [];
		page.on('request', (request) => {
			const file = /\/media\/([^?]+)/.exec(request.url())?.[1];
			if (file) asked.push(file);
		});
		return asked;
	}

	test('the rows play the small ones, only near the screen', async ({ page, server }) => {
		await seedPlan(
			server,
			ids.map((id) => planItem(id))
		);
		await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
		const asked = follow(page);
		await open(page, '/plan');
		await planRows(page).nth(0).scrollIntoViewIfNeeded();
		await expect(planRows(page).nth(0).locator('video')).toHaveCount(1);
		await page.waitForTimeout(800);
		expect(asked).toContain('fullpushup-s.mp4');
		expect(asked.filter((file) => /^[a-z]+\.mp4$/.test(file))).toEqual([]);
		expect(asked).not.toContain('vrow-s.mp4');
		await expect(planRows(page).nth(8).locator('video')).toHaveCount(0);
		for (const row of await planRows(page).all()) {
			if ((await row.locator('[lang=en]').first().textContent())!.trim().length < 20) {
				expect((await box(row)).height).toBeLessThanOrEqual(72);
			}
		}
		await expect(page.getByText(/^Model 3D/)).toBeVisible();
		const { width } = await box(planRows(page).nth(1));
		await drag(page, planRows(page).nth(1).locator('img'), { dx: width * 0.6 });
		await expect(planRows(page)).toHaveCount(8);
	});

	test('the info has the large one, from the drawer and while logging', async ({
		page,
		server
	}) => {
		await seedPlan(server, three());
		await open(page, '/');
		const asked = follow(page);
		await homeRows(page).nth(0).getByRole('button').first().tap();
		const drawer = page.getByRole('dialog', { name: PUSHUP });
		await drawer.getByRole('link', { name: 'Cum se face' }).tap();
		await expect(page).toHaveURL('/exercitii/fullpushup');
		await expect.poll(() => asked).toContain('fullpushup.mp4');
		const viewport = page.viewportSize()!;
		const picture = await box(page.getByRole('figure').locator('video'));
		if (viewport.width < 768) expect(picture.width).toBe(viewport.width);
		await expect(page.getByRole('heading', { name: 'Cum se face' })).toBeInViewport();
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(page).toHaveURL('/');

		await open(page, `/log/${randomUUID()}?exercise=curl`);
		expect(asked).not.toContain('curl.mp4');
		await button(page, CURL).tap();
		await expect(page.getByRole('dialog').getByRole('figure')).toBeVisible();
		await expect.poll(() => asked).toContain('curl.mp4');
		await expectNoSidewaysScroll(page);
	});
});
