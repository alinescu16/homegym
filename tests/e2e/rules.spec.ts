import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	eveningTz,
	expectAccessible,
	expectNoSidewaysScroll,
	patch,
	planItem,
	planOf,
	pressMain,
	seedEntry,
	send
} from './helpers';

test.setTimeout(60_000);
// So that an hour ago is still today.
test.use({ serverEnv: { APP_TZ: eveningTz() } });

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const chosenWeight = (page: Page) =>
	page.getByRole('listbox', { name: 'Greutate' }).getByRole('option', { selected: true });
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });

/** Sets without the clock, all today. */
async function seedSets(url: string, exerciseId: string, count: number, ago = 90 * MIN) {
	await seedEntry(url, {
		exerciseId,
		startedAt: Date.now() - ago,
		sets: Array.from({ length: count }, () => ({ reps: 5 })),
		finished: true
	});
}

async function openNew(page: Page, exercise: string, query = ''): Promise<void> {
	await page.goto(`/log/${randomUUID()}?exercise=${exercise}${query}`, {
		waitUntil: 'networkidle'
	});
}

test.describe('on Azi', () => {
	const WARNING = 'Pieptul are 11 seturi azi, peste limita de 10.';
	const section = (page: Page) => page.getByRole('region', { name: 'Mușchi lucrați' });

	test('nothing to say about an empty log', async ({ page }) => {
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(page.getByText('Încă nimic azi.')).toBeVisible();
		await expect(page.getByText('peste limita')).toHaveCount(0);
	});

	test('a warning follows the sets, also without the laptop', async ({ page, context, server }) => {
		await seedSets(server.url, 'pushup', 9);
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(section(page)).toBeVisible();
		await expect(page.getByText('peste limita')).toHaveCount(0);

		const logging = await context.newPage();
		await openNew(logging, 'pushup');
		await button(logging, 'Scrie fără ceas').tap();
		await server.stop();
		await pressMain(logging, 'Salvează setul');
		await pressMain(logging, 'Salvează setul');
		await expect(section(page).getByText(WARNING)).toBeVisible({ timeout: 10_000 });
		await expect(section(page).getByRole('listitem').filter({ hasText: WARNING })).toHaveCount(1);
	});

	test('the days before count', async ({ page, server }) => {
		await seedSets(server.url, 'pushup', 6, DAY + 90 * MIN);
		await seedSets(server.url, 'pushup', 6);
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(section(page).getByText('Pieptul are 6 seturi azi, după 6 ieri.')).toBeVisible();
		await expectAccessible(page);
	});
});

test.describe('growing too fast', () => {
	const LINE = 'Săptămâna asta faci mult peste obicei';
	const usual = async (url: string) => {
		for (const weeks of [1, 2, 3]) await seedSets(url, 'pushup', 5, weeks * 7 * DAY + 90 * MIN);
	};

	test('is said once a week at most', async ({ page, server }) => {
		await usual(server.url);
		await seedSets(server.url, 'pushup', 12);
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(page.getByText(LINE)).toHaveCount(1);
		await expectAccessible(page);
		const saved = page.waitForResponse('/api/settings');
		await button(page, 'Ascunde sfatul').tap();
		await expect(page.getByText(LINE)).toHaveCount(0);
		await saved;
		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByText('peste limita de 10.')).toBeVisible();
		await expect(page.getByText(LINE)).toHaveCount(0);
	});

	test('not again after the plan was changed for it', async ({ page, server }) => {
		await usual(server.url);
		await seedSets(server.url, 'pushup', 8);
		const today = new Intl.DateTimeFormat('en-CA', { timeZone: server.env.APP_TZ }).format();
		const plan = planOf(today, [planItem('bench', { sets: 5 }), planItem('squat')]);
		expect((await send(server.url, 'PUT', `/api/plans/${randomUUID()}`, plan)).ok).toBe(true);
		await page.goto('/plan', { waitUntil: 'networkidle' });
		await expect(page.getByText(LINE)).toBeVisible();
		await page.getByRole('button', { name: /^Barbell bench press/ }).tap();
		await button(page, 'Scoate din plan').tap();
		await expect(page.getByText(LINE)).toHaveCount(0);
		const saved = page.waitForResponse('/api/settings');
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await saved;
		await seedSets(server.url, 'pushup', 4, 60 * MIN);
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(page.getByText('peste limita de 10.')).toBeVisible();
		await expect(page.getByText(LINE)).toHaveCount(0);
	});
});

test.describe('the next weight', () => {
	const seedBench = (url: string) => {
		const startedAt = Date.now() - 3 * DAY;
		return seedEntry(url, {
			exerciseId: 'bench',
			startedAt,
			sets: [0, 1, 2].map((n) => ({
				startedAt: startedAt + n * 2 * MIN,
				stoppedAt: startedAt + n * 2 * MIN + 30_000,
				reps: 8,
				weightG: 60_000
			})),
			finished: true
		});
	};

	test('is said, and the wheel opens there', async ({ page, server }) => {
		await seedBench(server.url);
		await openNew(page, 'bench');
		await expect(page.getByText('Propunere: 65 kg × 5. Ai făcut toate repetările.')).toBeVisible();
		await expect(chosenWeight(page)).toHaveText('65 kg');
		await expectNoSidewaysScroll(page);
	});

	test('only where there is a weight, and not for a day gone by', async ({ page }) => {
		await openNew(page, 'pushup');
		await expect(button(page, 'Start')).toBeVisible();
		await expect(page.getByText('Propunere')).toHaveCount(0);
		const day = new Date(Date.now() - 5 * DAY).toISOString().slice(0, 10);
		await openNew(page, 'bench', `&day=${day}`);
		await expect(button(page, 'Salvează setul')).toBeVisible();
		await expect(page.getByText('Propunere')).toHaveCount(0);
	});
});

test.describe('a heavy exercise begun cold', () => {
	const cold = (page: Page) => page.getByText('Începe cu câteva repetări doar cu bara.');

	test('is said until its first Start', async ({ page, server }) => {
		await seedSets(server.url, 'pushup', 1, 70 * MIN);
		await openNew(page, 'bench');
		await expect(cold(page)).toBeVisible();
		await expectAccessible(page);
		await button(page, 'Scrie fără ceas').tap();
		await expect(cold(page)).toHaveCount(0);
		await button(page, 'Cu ceas').tap();
		await expect(cold(page)).toBeVisible();
		await pressMain(page, 'Start');
		await expect(cold(page)).toHaveCount(0);
		await pressMain(page, 'Stop');
		await expect(cold(page)).toHaveCount(0);
	});

	test('not soon after another set, not for a day gone by, not for light work', async ({
		page,
		server
	}) => {
		await openNew(page, 'curl');
		await expect(button(page, 'Start')).toBeVisible();
		await expect(cold(page)).toHaveCount(0);
		const day = new Date(Date.now() - 5 * DAY).toISOString().slice(0, 10);
		await openNew(page, 'bench', `&day=${day}`);
		await expect(button(page, 'Salvează setul')).toBeVisible();
		await expect(cold(page)).toHaveCount(0);
		await seedSets(server.url, 'pushup', 1, 10 * MIN);
		await openNew(page, 'bench');
		await expect(button(page, 'Start')).toBeVisible();
		await expect(cold(page)).toHaveCount(0);
	});
});

test.describe('the limits', () => {
	const LABELS = [
		'Seturi pe zi, cel mult',
		'Seturi pe săptămână, cel mult',
		'Seturi pe săptămână, ținta',
		'Mai multe seturi decât de obicei, cel mult',
		'Seturi pe mușchi, două zile la rând'
	];
	const values = async (page: Page) =>
		Promise.all(LABELS.map((label) => field(page, label).inputValue()));
	const FIRST = ['10', '20', '10', '60', '5'];

	test('can be changed, and brought back', async ({ page, server }) => {
		await seedSets(server.url, 'pushup', 11);
		await page.goto('/setari', { waitUntil: 'networkidle' });
		await page.getByRole('link', { name: 'Reguli' }).tap();
		await expect(page).toHaveURL('/setari/reguli');
		await expect(page.getByRole('textbox')).toHaveCount(5);
		expect(await values(page)).toEqual(FIRST);
		for (const [index, label] of LABELS.entries()) {
			await expect(page.getByRole('textbox').nth(index)).toHaveAccessibleName(label);
		}
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);

		const day = field(page, 'Seturi pe zi, cel mult');
		await day.fill('12');
		await day.press('Enter');
		await page.waitForTimeout(500);
		await page.reload({ waitUntil: 'networkidle' });
		expect(await values(page)).toEqual(['12', ...FIRST.slice(1)]);
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(page.getByRole('region', { name: 'Mușchi lucrați' })).toBeVisible();
		await expect(page.getByText('peste limita')).toHaveCount(0);

		await page.goto('/setari/reguli', { waitUntil: 'networkidle' });
		await button(page, 'Revino la valorile inițiale').tap();
		await expect.poll(() => values(page)).toEqual(FIRST);
		await button(page, 'Anulează').tap();
		await expect.poll(() => values(page)).toEqual(['12', ...FIRST.slice(1)]);
		await button(page, 'Revino la valorile inițiale').tap();
		await expect.poll(() => values(page)).toEqual(FIRST);
		await page.waitForTimeout(500);
		await page.goto('/', { waitUntil: 'networkidle' });
		await expect(page.getByText('peste limita de 10.')).toBeVisible();
	});

	test('that contradict each other come back', async ({ page }) => {
		await page.goto('/setari/reguli', { waitUntil: 'networkidle' });
		const aim = field(page, 'Seturi pe săptămână, ținta');
		await aim.fill('21');
		await aim.press('Enter');
		await expect(page.getByText('Ținta pe săptămână nu poate fi peste maxim.')).toBeVisible();
		await expect(aim).toHaveValue('10');
		await aim.fill('101');
		await aim.press('Enter');
		await expect(page.getByText('Scrie un număr întreg între 1 și 100.')).toBeVisible();
		await expect(aim).toHaveValue('10');
	});

	test('through the API', async ({ server }, { project }) => {
		test.skip(project.name === 'tablet', "doesn't depend on the screen");
		const change = async (body: object) => {
			const response = await patch(server.url, '/api/settings', body);
			return { status: response.status, body: (await response.json()) as unknown };
		};
		const first = {
			dayMax: 10,
			weekMax: 20,
			weekAim: 10,
			jumpPercent: 60,
			recoveryMax: 5
		};
		expect(await change({ limits: { dayMax: 12 } })).toEqual({
			status: 200,
			body: { limits: { ...first, dayMax: 12 } }
		});
		expect(await change({ limits: { recoveryMax: 6 } })).toMatchObject({
			body: { limits: { ...first, dayMax: 12, recoveryMax: 6 } }
		});
		for (const limits of [
			{ dayMax: 0 },
			{ dayMax: 41 },
			{ weekMax: 101 },
			{ jumpPercent: 201 },
			{ dayMax: 1.5 },
			{ other: 1 }
		]) {
			expect((await change({ limits })).status, JSON.stringify(limits)).toBe(400);
		}
		expect((await change({})).status).toBe(400);
		const error = 'Ținta pe săptămână nu poate fi peste maxim.';
		for (const limits of [{ weekAim: 21 }, { weekMax: 9 }]) {
			expect(await change({ limits })).toEqual({ status: 400, body: { error } });
		}
		expect(await change({ limits: null })).toEqual({ status: 200, body: { limits: first } });
		expect(await change({ restSound: false })).toEqual({ status: 200, body: { restSound: false } });
	});
});
