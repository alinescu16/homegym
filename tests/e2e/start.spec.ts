import type { Page } from '@playwright/test';
import type { AppState } from '../../src/lib/domain/log';
import { addDays, dayOf } from '../../src/lib/domain/day';
import { expect, test } from './fixtures';
import {
	box,
	expectAccessible,
	expectNoSidewaysScroll,
	eveningTz,
	pick,
	pressMain,
	readLog,
	seedEntry
} from './helpers';

test.setTimeout(60_000);
test.use({ serverEnv: { APP_TZ: eveningTz() } });

const MIN = 60_000;
const HOUR = 60 * MIN;
const PUSHUP = 'Fast incline push-up';

const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const bar = (page: Page) =>
	page.getByRole('link', { name: PUSHUP }).and(page.locator('[data-bar]'));
const recent = (page: Page) => page.getByRole('region', { name: 'Recente' });
const timer = (page: Page, name: 'Set' | 'Pauză') => page.getByRole('timer', { name });
const idOf = (page: Page) => new URL(page.url()).pathname.split('/').at(-1)!;
const openOf = async (url: string) =>
	((await (await fetch(`${url}/api/state`)).json()) as AppState).open;

/** Push-ups with one set, begun `agoMs` ago and still running unless `stopped`. */
function pushups(url: string, agoMs: number, stopped = false) {
	const startedAt = Date.now() - agoMs;
	const set = stopped ? { startedAt, stoppedAt: startedAt + 30_000, reps: 9 } : { startedAt };
	return seedEntry(url, { exerciseId: 'pushup', startedAt, sets: [set] });
}
const old = (url: string, exerciseId: string, hours: number, reps = 10) => {
	const startedAt = Date.now() - hours * HOUR;
	const sets = [{ startedAt, stoppedAt: startedAt + 30_000, reps }];
	return seedEntry(url, { exerciseId, startedAt, sets, finished: true });
};

test.describe('/adauga', () => {
	test('a tap opens logging', async ({ page }) => {
		await open(page, '/adauga');
		await expect(recent(page)).toHaveCount(0);
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		await page.getByRole('searchbox').fill('incline push');
		await button(page, PUSHUP)
			.or(page.getByRole('button', { name: PUSHUP }))
			.first()
			.tap();
		await expect(page).toHaveURL(/\/log\/[\da-f-]{36}\?exercise=pushup$/);
		await expect(button(page, 'Start')).toBeVisible();
	});

	test('a past day is passed on, a malformed one is ignored', async ({ page, server }) => {
		const { tz } = (await (await fetch(`${server.url}/api/state`)).json()) as AppState;
		const day = addDays(dayOf(Date.now(), tz), -2);
		await open(page, `/adauga?zi=${day}`);
		await page.getByRole('button', { name: PUSHUP }).first().tap();
		await expect(page).toHaveURL(new RegExp(`\\?exercise=pushup&day=${day}$`));
		await expect(button(page, 'Salvează setul')).toBeVisible();

		await open(page, '/adauga?zi=2026-13-45');
		await page.getByRole('button', { name: PUSHUP }).first().tap();
		await expect(page).toHaveURL(/\?exercise=pushup$/);
		await expect(button(page, 'Start')).toBeVisible();
	});

	test('the exercise that is going on is continued, but not for a past day', async ({
		page,
		server
	}) => {
		const { id } = await pushups(server.url, MIN, true);
		await open(page, '/adauga');
		await page.getByRole('button', { name: PUSHUP }).first().tap();
		await expect(page).toHaveURL(`/log/${id}?exercise=pushup`);
		await open(page, '/adauga?zi=2026-01-05');
		await page.getByRole('button', { name: PUSHUP }).first().tap();
		await expect(page).toHaveURL(/&day=2026-01-05$/);
		expect(idOf(page)).not.toBe(id);
	});
});

test('"Recente" has the last 6 exercises, until something is searched', async ({
	page,
	server
}) => {
	// The calf raise can't be done with what is at home, so it takes nobody's place.
	const ids = ['walk', 'plank', 'calf', 'pushup', 'goblet', 'floorpress', 'deadlift', 'suitcase'];
	for (const [index, id] of ids.entries()) await old(server.url, id, 40 - index);
	await old(server.url, 'pushup', 2);
	for (const path of ['/exercitii', '/adauga']) {
		await open(page, path);
		await expect(recent(page).getByRole('listitem')).toHaveCount(6);
		await expect(recent(page).getByRole('listitem').first()).toContainText(PUSHUP);
		await expect(recent(page)).not.toContainText(/walk|calf/i);
		await page.getByRole('searchbox').fill('push');
		await expect(recent(page)).toHaveCount(0);
		await page.getByRole('searchbox').fill('');
		await expect(recent(page)).toHaveCount(1);
		await button(page, 'Filtre').tap();
		await page.getByRole('dialog').getByRole('switch').first().tap();
		await expect(recent(page)).toHaveCount(0);
	}
});

test.describe('/exercitii/[id]', () => {
	test('the last three results and "Începe"', async ({ page, server }) => {
		await old(server.url, 'pushup', 100, 7);
		await old(server.url, 'pushup', 75, 8);
		await old(server.url, 'pushup', 50, 9);
		const { id } = await old(server.url, 'pushup', 25, 11);
		await open(page, '/exercitii/pushup');
		const region = page.getByRole('region', { name: 'Ultimele dăți' });
		const results = region.getByRole('listitem').getByRole('link');
		await expect(results).toHaveText([/1 × 11/, /1 × 9/, /1 × 8/]);
		await expect(region.getByRole('link', { name: 'Vezi progresul' })).toBeVisible();
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		await expect(button(page, 'Începe')).toBeInViewport({ ratio: 1 });
		// What is last on the page can be read above the button.
		await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
		const end = await box(page.getByRole('main').getByRole('region').last());
		expect(end.y + end.height).toBeLessThanOrEqual((await box(button(page, 'Începe'))).y);

		await results.first().tap();
		await expect(page).toHaveURL(`/log/${id}?exercise=pushup`);
		await page.goBack();
		await button(page, 'Începe').tap();
		await expect(page).toHaveURL(/\/log\/[\da-f-]{36}\?exercise=pushup$/);
		expect(idOf(page)).not.toBe(id);
		await expect(button(page, 'Start')).toBeVisible();
	});

	test('without the equipment there is no "Începe"', async ({ page }) => {
		await open(page, '/exercitii/squat');
		await expect(button(page, 'Începe')).toHaveCount(0);
		await expect(page.getByRole('region', { name: 'Ultimele dăți' })).toHaveCount(0);
	});
});

test.describe('the bar', () => {
	test('shows the running set, then its rest, and opens the entry', async ({ page, server }) => {
		const { id } = await pushups(server.url, 35_000);
		await open(page, '/exercitii');
		await expect(bar(page)).toContainText(PUSHUP);
		await expect(timer(page, 'Set')).toHaveText(/Set\s*0:(3|4)\d/);
		const before = await timer(page, 'Set').textContent();
		await expect(timer(page, 'Set')).not.toHaveText(before!);
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		await bar(page).tap();
		await expect(page).toHaveURL(`/log/${id}?exercise=pushup`);
		await expect(bar(page)).toHaveCount(0);
		await pressMain(page, 'Stop');
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(page).toHaveURL('/');
		await page.getByRole('link', { name: 'Exerciții', exact: true }).tap();
		await expect(timer(page, 'Pauză')).toHaveText(/Pauză\s*0:\d\d/);
		await bar(page).tap();
		await button(page, 'Gata exercițiul').tap();
		await button(page, 'Gata').tap();
		await expect(page).toHaveURL('/');
		await expect(bar(page)).toHaveCount(0);
	});

	test('hides nothing', async ({ page, server }) => {
		await pushups(server.url, 35_000);
		await open(page, '/exercitii');
		const wide = page.viewportSize()!.width >= 768;
		const tabs = await box(page.getByRole('navigation', { name: 'Principal' }));
		const at = await box(bar(page));
		if (wide) {
			expect(at.y).toBe(0);
			expect(at.x).toBeGreaterThanOrEqual(tabs.x + tabs.width - 1);
			const title = await box(page.getByRole('heading', { level: 1 }));
			expect(title.y).toBeGreaterThanOrEqual(at.y + at.height);
		} else {
			expect(Math.abs(at.y + at.height - tabs.y)).toBeLessThanOrEqual(1);
		}
		await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
		const search = await box(page.getByRole('searchbox'));
		const row = await box(page.getByRole('main').getByRole('listitem').last());
		if (wide) expect(search.y).toBeGreaterThanOrEqual(at.y + at.height);
		else expect(row.y + row.height).toBeLessThanOrEqual(at.y);
	});

	test('is everywhere but on Azi, which has "Continuă"', async ({ page, server }) => {
		await pushups(server.url, 35_000);
		for (const path of ['/exercitii', '/exercitii/pushup', '/progres', '/plan', '/setari']) {
			await open(page, path);
			await expect(bar(page)).toBeVisible();
		}
		await page.getByRole('link', { name: 'Azi', exact: true }).tap();
		await expect(page.getByRole('link', { name: `Continuă: ${PUSHUP}` })).toBeVisible();
		await expect(page.locator('[data-bar]')).toHaveCount(0);
		// Nor is its place kept.
		const heights = await page.evaluate(() => {
			const style = getComputedStyle(document.documentElement);
			return ['--open-top', '--open-bottom'].map((name) => style.getPropertyValue(name));
		});
		expect(heights).toEqual(['0px', '0px']);
	});

	test('is gone 10 minutes after the last set', async ({ page, server }) => {
		await pushups(server.url, 9 * MIN, true);
		await page.clock.install();
		await open(page, '/exercitii');
		await expect(bar(page)).toBeVisible();
		await page.clock.fastForward(2 * MIN);
		await expect(bar(page)).toHaveCount(0);
	});
});

test.describe('Start while another exercise runs', () => {
	const question = (page: Page) =>
		page.getByRole('alertdialog', { name: `Ai un set pornit la ${PUSHUP}. Îl opresc?` });
	const stale = (page: Page) =>
		page.getByRole('dialog', { name: 'Setul a rămas pornit. Cât a durat?' });
	const start = async (page: Page) => {
		await open(page, '/log/11111111-1111-4111-8111-111111111111?exercise=plank');
		await pressMain(page, 'Start');
	};

	for (const away of [false, true]) {
		test(`asks first${away ? ', with the laptop away' : ''}`, async ({ page, server }) => {
			// The second set had 12 last time, which is what its wheel would show.
			const before = Date.now() - 26 * HOUR;
			await seedEntry(server.url, {
				exerciseId: 'pushup',
				startedAt: before,
				sets: [{ startedAt: before, stoppedAt: before + 30_000, reps: 12 }],
				finished: true
			});
			const { id, setIds } = await pushups(server.url, 40_000);
			await open(page, '/log/11111111-1111-4111-8111-111111111111?exercise=plank');
			if (away) await server.stop();
			await pressMain(page, 'Start');
			await expect(question(page)).toBeVisible();
			await expectAccessible(page);
			await button(page, 'Înapoi').tap();
			await expect(question(page)).toHaveCount(0);
			await expect(button(page, 'Start')).toBeVisible();

			await pressMain(page, 'Start');
			await button(page, 'Oprește și continuă').tap();
			await expect(button(page, 'Stop')).toBeVisible();
			await expect(timer(page, 'Set')).toContainText(/0:0\d/);
			if (away) await server.restart();
			await expect
				.poll(async () => (await openOf(server.url))?.exerciseId, { timeout: 20_000 })
				.toBe('plank');
			const other = await readLog(server.url, id);
			expect(other?.finishedAt).not.toBeNull();
			expect(other?.sets).toMatchObject([{ id: setIds[0], reps: 12 }]);
			expect(other?.sets[0].durationMs).toBeGreaterThan(39_000);
		});
	}

	test('no question while it only rests', async ({ page, server }) => {
		const { id } = await pushups(server.url, MIN, true);
		await start(page);
		await expect(button(page, 'Stop')).toBeVisible();
		await expect(question(page)).toHaveCount(0);
		await expect.poll(async () => (await readLog(server.url, id))?.finishedAt).not.toBeNull();
	});

	test('a set left running is asked about first, then Start goes on', async ({ page, server }) => {
		const { id } = await pushups(server.url, 31 * MIN);
		await start(page);
		await expect(stale(page)).toContainText(PUSHUP);
		await expect(question(page)).toHaveCount(0);
		await expectAccessible(page);
		await button(page, 'Închide').tap();
		await expect(button(page, 'Start')).toBeVisible();
		await pressMain(page, 'Start');
		await pick(page, 'Secunde', '40', stale(page));
		await button(page, 'Salvează').tap();
		await expect(stale(page)).toHaveCount(0);
		await expect(button(page, 'Stop')).toBeVisible();
		await expect
			.poll(async () => (await readLog(server.url, id))?.sets)
			.toMatchObject([{ durationMs: 40_000, reps: 10 }]);
	});

	test('a set left running can be deleted', async ({ page, server }) => {
		const { id } = await pushups(server.url, 31 * MIN);
		await start(page);
		await stale(page).getByRole('button', { name: 'Șterge setul' }).tap();
		await expect(button(page, 'Stop')).toBeVisible();
		await expect
			.poll(async () => (await readLog(server.url, id))?.sets.length, { timeout: 15_000 })
			.toBe(0);
	});
});
