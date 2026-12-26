import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { dayOf } from '../../src/lib/domain/day';
import type { AppState } from '../../src/lib/domain/log';
import type { PlanItem } from '../../src/lib/domain/plan';
import { expect, test } from './fixtures';
import {
	eveningTz,
	expectAccessible,
	expectNoSidewaysScroll,
	planItem,
	planOf,
	pressMain,
	readLog,
	seedEntry,
	send,
	type Server
} from './helpers';

test.setTimeout(90_000);
const APP_TZ = eveningTz();
test.use({ serverEnv: { APP_TZ } });

const MIN = 60_000;
const button = (scope: Page | Locator, name: string | RegExp) =>
	scope.getByRole('button', { name, exact: true });
const heading = (page: Page) => page.getByRole('heading', { level: 2 }).first();
const rows = (page: Page) => page.getByRole('list', { name: 'Exerciții' }).locator(':scope > li');
const card = (page: Page) => page.getByRole('link', { name: /^Sesiunea de azi/ });
const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });
const entryId = (page: Page) => new URL(page.url()).pathname.split('/').at(-1)!;

const five = () => [
	planItem('floorpress', { targetLow: 6, targetHigh: 9, weightG: 40_000 }),
	planItem('vrow', { sets: 1, weightG: 20_000 }),
	planItem('fullpushup', { sets: 1 }),
	planItem('curl', { sets: 1, weightG: 12_500 }),
	planItem('plank', { sets: 1, targetLow: 15, targetHigh: 40 })
];

async function seedPlan(server: Server, items: PlanItem[], id: string = randomUUID()) {
	const body = planOf(dayOf(Date.now(), APP_TZ), items);
	expect((await send(server.url, 'PUT', `/api/plans/${id}`, body)).status).toBe(200);
	return id;
}

/** One set of an item, some minutes ago; without `finished` its entry ended by itself. */
const doItem = (
	server: Server,
	{ id, exerciseId }: PlanItem,
	{ ago = 30 * MIN, finished = true } = {}
) =>
	seedEntry(server.url, {
		exerciseId,
		startedAt: Date.now() - ago,
		sets: [{ startedAt: Date.now() - ago, stoppedAt: Date.now() - ago + 30_000, reps: 5 }],
		finished,
		planItemId: id
	});

/** Starts an item from its drawer. */
async function fromRow(page: Page, index: number, label: 'Începe' | 'Continuă'): Promise<void> {
	await rows(page).nth(index).getByRole('button').first().tap();
	await button(page.getByRole('dialog'), label).tap();
}

async function oneSet(page: Page): Promise<void> {
	await pressMain(page, 'Start');
	await pressMain(page, 'Stop');
}

test('a session of five, from the first to the last', async ({ page, server }) => {
	const items = five();
	const planId = await seedPlan(server, items);
	await open(page, '/plan');
	await button(page, 'Începe sesiunea').tap();
	await expect(page.getByText('Exercițiul 1 din 5', { exact: true })).toBeVisible();
	await expect(heading(page)).toHaveText(/^Setul 1\s+din 3$/);
	await expect(
		page.getByRole('listbox', { name: 'Greutate' }).getByRole('option', { selected: true })
	).toHaveText('40 kg');
	await expect(page.getByText('Propunere')).toHaveCount(0);
	const first = entryId(page);

	for (const n of [1, 2]) {
		await oneSet(page);
		await expect(heading(page)).toHaveText(new RegExp(`^Setul ${n + 1}\\s+din 3$`));
	}
	await pressMain(page, 'Start');
	await page.waitForTimeout(750);
	const stop = await button(page, 'Stop').boundingBox();
	// A double tap doesn't finish the exercise, nor begin another set.
	await page.touchscreen.tap(stop!.x + stop!.width - 40, stop!.y + 20);
	await page.touchscreen.tap(stop!.x + stop!.width - 40, stop!.y + 20);
	await expect(button(page, 'Încă un set')).toBeVisible();
	await page.touchscreen.tap(stop!.x + 40, stop!.y + 20);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(button(page, 'Gata exercițiul')).toHaveCount(1);
	await expect(heading(page)).toHaveText('3 din 3 seturi făcute');
	await expectAccessible(page);

	await pressMain(page, 'Încă un set');
	await expect(heading(page)).toHaveText('Setul 4');
	await pressMain(page, 'Stop');
	await expect(heading(page)).toHaveText('4 seturi făcute');
	await pressMain(page, 'Gata exercițiul');
	const drawer = page.getByRole('dialog', { name: 'Cum a fost?' });
	await expect(drawer.getByRole('button').filter({ hasText: /Următorul|plan/ })).toHaveText([
		/^\s*Următorul: V-handle landmine row\s*$/,
		'Înapoi la plan'
	]);
	await expectAccessible(page);

	// The plan can change; what was done doesn't.
	await seedPlan(server, [{ ...items[0], sets: 5, targetLow: 1 }, ...items.slice(1)], planId);
	for (const n of [2, 3, 4, 5]) {
		await button(page, /^Următorul: /).tap();
		await expect(page.getByText(`Exercițiul ${n} din 5`, { exact: true })).toBeVisible();
		await expect(heading(page)).toHaveText(/^Setul 1\s+din 1$/);
		await expect(drawer).toHaveCount(0);
		await oneSet(page);
		await pressMain(page, 'Gata exercițiul');
		await expect(drawer).toBeVisible();
	}
	await expect(button(page, /^Următorul/)).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/plan');
	await expect(page.getByText('Ai făcut tot planul.')).toBeVisible();
	await expect(button(page, /^(Începe|Continuă) sesiunea$/)).toHaveCount(0);
	expect(await readLog(server.url, first)).toMatchObject({
		planItemId: items[0].id,
		targetSets: 3,
		targetLow: 6,
		targetHigh: 9
	});
	await open(page, '/');
	await expect(card(page)).toHaveText(/5 din 5\s+făcute\s*Vezi planul/);
});

test('the plan under way, in any order', async ({ page, server }) => {
	const items = five();
	await seedPlan(server, items);
	const { id } = await doItem(server, items[1]);
	await open(page, '/plan');
	await expect(rows(page).nth(1)).toContainText('Făcut');
	await expect(rows(page).nth(0)).not.toContainText('Făcut');
	await fromRow(page, 2, 'Începe');
	await expect(page.getByText('Exercițiul 3 din 5', { exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Înapoi' }).tap();
	await expect(page).toHaveURL('/plan');

	await button(page, 'Continuă sesiunea').tap();
	await expect(page.getByText('Exercițiul 1 din 5', { exact: true })).toBeVisible();
	await oneSet(page);
	await page.getByRole('link', { name: 'Înapoi' }).tap();
	await expect(rows(page).nth(0)).toContainText('1 din 3 seturi');
	await expectAccessible(page);
	await fromRow(page, 0, 'Continuă');
	await expect(heading(page)).toHaveText(/^Setul 2\s+din 3$/);

	await open(page, '/');
	await expect(card(page)).toHaveText(/1 din 5\s+făcute\s*Continuă/);
	await expect(page.getByRole('link', { name: 'Planifică o sesiune' })).toHaveCount(0);
	await expectAccessible(page);

	await open(page, `/log/${id}`);
	await button(page, 'Șterge exercițiul').tap();
	await expect(page).toHaveURL('/');
	await expect(card(page)).toHaveText(/0 din 5/);
	await button(page, 'Anulează').tap();
	await expect(card(page)).toHaveText(/1 din 5/);
	await card(page).tap();
	await expect(page).toHaveURL('/plan');
	await page.setViewportSize({ width: 360, height: 640 });
	await expectNoSidewaysScroll(page);
});

test('a plan without exercises is no plan on Azi', async ({ page, server }) => {
	await seedPlan(server, []);
	await open(page, '/');
	await expect(page.getByRole('link', { name: 'Planifică o sesiune' })).toBeVisible();
	await expect(card(page)).toHaveCount(0);
});

test('ended by itself, the next entry is of the same item', async ({ page, server }) => {
	const [item] = five();
	await seedPlan(server, [item]);
	const stoppedAt = Date.now() - 9 * MIN - 50_000;
	const { id } = await seedEntry(server.url, {
		exerciseId: item.exerciseId,
		startedAt: stoppedAt - 30_000,
		sets: [{ startedAt: stoppedAt - 30_000, stoppedAt, reps: 6, weightG: 40_000 }],
		logType: 'weight_reps',
		load: 'barbell',
		planItemId: item.id
	});
	await page.clock.install();
	await open(page, `/log/${id}?exercise=${item.exerciseId}`);
	await expect(heading(page)).toHaveText(/^Setul 2\s+din 3$/);
	await page.clock.fastForward(15_000);
	await expect(page.getByText(/^Exercițiul s-a încheiat/)).toBeVisible();
	await pressMain(page, 'Start');
	await expect(page).not.toHaveURL(new RegExp(id));
	await expect(heading(page)).toHaveText(/^Setul 2\s+din 3$/);
	const state = async () =>
		((await (await fetch(`${server.url}/api/state`)).json()) as AppState).open;
	await expect.poll(async () => (await state())?.id).toBe(entryId(page));
	expect((await state())?.planItemId).toBe(item.id);
});

test('an item that leaves the plan, or was never in it', async ({ page, server }) => {
	const items = five();
	const planId = await seedPlan(server, items);
	await open(page, `/log/${randomUUID()}?exercise=floorpress`);
	await oneSet(page);
	await seedPlan(server, items.slice(1), planId);
	await expect(page.getByText('Exercițiul 1 din 5', { exact: true })).toHaveCount(0);
	await expect(heading(page)).toHaveText('Setul 2');
	await oneSet(page);
	await expect(heading(page)).toHaveText('Setul 3');

	await open(page, `/log/${randomUUID()}?exercise=pushup`);
	await expect(heading(page)).toHaveText('Setul 1');
	await expect(page.getByText(/^Exercițiul \d/)).toHaveCount(0);
});

test('without the clock, the planned sets lead to the end too', async ({ page, server }) => {
	const items = [planItem('fullpushup', { sets: 2 })];
	await seedPlan(server, items);
	await open(page, `/log/${randomUUID()}?exercise=fullpushup`);
	await button(page, 'Scrie fără ceas').tap();
	await pressMain(page, 'Salvează setul');
	await pressMain(page, 'Salvează setul');
	await pressMain(page, 'Încă un set');
	await expect(
		page.getByRole('region', { name: 'Notificări' }).getByText('Setul 3 salvat')
	).toBeVisible();
	await pressMain(page, 'Gata exercițiul');
	await expect(button(page, 'Înapoi la plan')).toBeVisible();
});

test('without the laptop the exercise can be done, not the next one opened', async ({
	page,
	server
}) => {
	const items = five().slice(0, 2);
	await seedPlan(server, items);
	await open(page, '/plan');
	await button(page, 'Începe sesiunea').tap();
	await expect(heading(page)).toHaveText(/^Setul 1/);
	await page.waitForLoadState('networkidle');
	await server.stop();
	for (let n = 0; n < 3; n++) await oneSet(page);
	await pressMain(page, 'Gata exercițiul');
	await button(page, /^Următorul: /).tap();
	await expect(page.getByText('Aplicația nu răspunde').first()).toBeVisible({ timeout: 10_000 });
});

test('outside a plan nothing changes', async ({ page, server }) => {
	await open(page, `/log/${randomUUID()}?exercise=fullpushup`);
	for (let n = 0; n < 3; n++) await oneSet(page);
	await expect(heading(page)).toHaveText('Setul 4');
	await expect(button(page, 'Start')).toBeVisible();
	await expect(button(page, 'Încă un set')).toHaveCount(0);
	expect((await readLog(server.url, entryId(page)))?.planItemId).toBeNull();
});

test.describe('stopped half way', () => {
	const text = (page: Page) => rows(page).locator('button').first();

	test('ended by itself it is half done, and Continuă goes on with it', async ({
		page,
		server
	}) => {
		const items = five().slice(0, 3);
		await seedPlan(server, items);
		await doItem(server, items[0], { finished: false });
		await open(page, '/');
		await expect(card(page)).toHaveText(/0 din 3\s+făcute\s*Continuă/);
		await card(page).tap();
		await expect(text(page)).toContainText('1 din 3 seturi');
		await expect(text(page)).not.toContainText('Făcut');
		await button(page, 'Continuă sesiunea').tap();
		await expect(page.getByText('Exercițiul 1 din 3', { exact: true })).toBeVisible();
		await expect(heading(page)).toHaveText(/^Setul 2\s+din 3$/);
		await oneSet(page);
		await expect(page.getByRole('list', { name: 'Seturi' })).toContainText('2.');
		await expect(heading(page)).toHaveText(/^Setul 3\s+din 3$/);
		await oneSet(page);
		await pressMain(page, 'Gata exercițiul');
		await expect(button(page, /^Următorul/)).toContainText('V-handle landmine row');
		await button(page, 'Înapoi la plan').tap();
		await expect(text(page)).toContainText('Făcut');
	});

	test('ended by hand it is done with fewer sets', async ({ page, server }) => {
		const items = five().slice(0, 2);
		await seedPlan(server, items);
		await open(page, '/plan');
		await button(page, 'Începe sesiunea').tap();
		await oneSet(page);
		await button(page, 'Gata exercițiul').tap();
		await expect(button(page, /^Următorul/)).toBeVisible();
		await button(page, 'Înapoi la plan').tap();
		await expect(text(page)).toContainText(/Făcut\s+· 1 din 3 seturi/);
		await button(page, 'Continuă sesiunea').tap();
		await expect(page.getByText('Exercițiul 2 din 2', { exact: true })).toBeVisible();
	});

	test('the one under way comes before the first undone', async ({ page, server }) => {
		const items = five().slice(0, 3);
		await seedPlan(server, items);
		await open(page, '/plan');
		await fromRow(page, 2, 'Începe');
		await pressMain(page, 'Start');
		const id = entryId(page);
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await button(page, 'Continuă sesiunea').tap();
		await expect(page).toHaveURL(new RegExp(id));
	});

	test('the one under way with its sets done gives way to the next', async ({ page, server }) => {
		const items = five().slice(0, 3);
		await seedPlan(server, items);
		await open(page, '/plan');
		await fromRow(page, 1, 'Începe');
		await oneSet(page);
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(rows(page).nth(1)).toContainText('Făcut');
		await button(page, 'Continuă sesiunea').tap();
		await expect(page.getByText('Exercițiul 1 din 3', { exact: true })).toBeVisible();
	});

	test('started from the list, it counts for the plan', async ({ page, server }) => {
		const items = five().slice(0, 2);
		await seedPlan(server, items);
		await open(page, '/');
		await expect(card(page)).toHaveText(/0 din 2\s+făcute\s*Începe\s*$/);
		await open(page, `/exercitii/${items[1].exerciseId}`);
		await button(page, 'Începe').tap();
		await expect(page.getByText('Exercițiul 2 din 2', { exact: true })).toBeVisible();
		await oneSet(page);
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(rows(page).nth(1)).toContainText('Făcut');
	});

	test('offline, the sets from before still count', async ({ page, server }) => {
		const [item] = five();
		await seedPlan(server, [item]);
		await open(page, '/plan');
		await button(page, 'Începe sesiunea').tap();
		await expect(heading(page)).toHaveText(/^Setul 1/);
		await page.waitForLoadState('networkidle');
		await server.stop();
		await page.clock.install();
		await oneSet(page);
		await page.clock.fastForward(11 * MIN);
		await expect(page.getByText(/^Exercițiul s-a încheiat/)).toBeVisible();
		await expect(heading(page)).toHaveText(/^Setul 2\s+din 3$/);
		await pressMain(page, 'Start');
		await expect(page.getByText('Pornesc…')).toHaveCount(0, { timeout: 15_000 });
		await expect(heading(page)).toHaveText(/^Setul 2\s+din 3$/);
		await expect(button(page, 'Stop')).toBeVisible();
	});
});
