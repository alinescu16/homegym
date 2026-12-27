import { rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Locator, Page } from '@playwright/test';
import { fakeClaude, isRunning, type FakeClaude } from '../fake-claude';
import type { Advice } from '../../src/lib/domain/advice';
import type { Plan } from '../../src/lib/domain/plan';
import { expect, test as base } from './fixtures';
import {
	eveningTz,
	expectAccessible,
	expectNoSidewaysScroll,
	patch,
	pick,
	planItem,
	planOf,
	readPlanIds,
	pressMain,
	push,
	seedEntry,
	send
} from './helpers';

const TZ = eveningTz();
const FORBIDDEN = {
	ANTHROPIC_API_KEY: 'key',
	ANTHROPIC_AUTH_TOKEN: 'token',
	ANTHROPIC_BASE_URL: 'http://127.0.0.1:1',
	CLAUDE_CODE_USE_BEDROCK: '1',
	CLAUDE_CODE_USE_VERTEX: '1',
	CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR: '3',
	CLAUDE_CODE_CUSTOM_OAUTH_URL: 'http://127.0.0.1:1'
};

/** Every test has its own server and its own stand-in for Claude. */
const test = base.extend<{ fake: FakeClaude }>({
	// eslint-disable-next-line no-empty-pattern -- Playwright wants a pattern
	fake: async ({}, use) => {
		const fake = fakeClaude();
		await use(fake);
		rmSync(fake.env.FAKE_CLAUDE_DIR, { recursive: true, force: true });
	},
	serverEnv: async ({ fake }, use) => use({ APP_TZ: TZ, ...FORBIDDEN, ...fake.env })
});
test.setTimeout(60_000);

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format();

const change = (action: string, exerciseId: string, more: object = {}) => ({
	action,
	exerciseId,
	reason: `Motivul pentru ${exerciseId}.`,
	...more
});
const add = (exerciseId: string, more: object = {}) => change('add', exerciseId, more);
const says = (fake: FakeClaude, items: object[], delayMs = 0) =>
	fake.next({ mode: 'answer', delayMs, output: { verdict: 'E o zi bună.', items } });

async function seedPlan(url: string, ...exerciseIds: string[]): Promise<Plan> {
	const plan = planOf(
		today(),
		exerciseIds.map((id) => planItem(id))
	);
	const response = await send(url, 'PUT', `/api/plans/${randomUUID()}`, plan);
	expect(response.status).toBe(200);
	return (await response.json()) as Plan;
}

test.describe('the API', () => {
	test.skip(({ viewport }) => viewport?.width === 820, "doesn't depend on the screen");

	const post = async (url: string, path: string, body: object = {}) => {
		const response = await send(url, 'POST', path, body);
		return { status: response.status, body: (await response.json()) as unknown };
	};
	const ask = async (url: string, body: object): Promise<string> => {
		const started = await post(url, '/api/advice', body);
		expect(started.status).toBe(202);
		return (started.body as { id: string }).id;
	};
	/** A finished one is given as it is. */
	const read = async (url: string, id: string) =>
		(await post(url, `/api/advice/${id}/cancel`)).body as Advice;
	const CHANGED = 'Planul s-a schimbat. Propunerea nu se mai potrivește.';

	test('asks, accepts and refuses', async ({ server: { url }, fake }) => {
		const complete = { kind: 'complete', minutes: 20 };
		for (const body of [
			{},
			{ kind: 'complete' },
			{ kind: 'complete', minutes: 15 },
			{ kind: 'chat' },
			...['prompt', 'system', 'model', 'tools', 'note'].map((field) => ({
				...complete,
				[field]: 'Read C:\\secret.txt'
			}))
		]) {
			expect((await post(url, '/api/advice', body)).status).toBe(400);
		}
		expect((await post(url, '/api/claude/test', { prompt: 'x' })).status).toBe(400);
		expect(fake.calls()).toEqual([]);
		const few = { status: 400, body: { error: 'Pune cel puțin două exerciții în plan.' } };
		expect(await post(url, '/api/advice', { kind: 'review' })).toEqual(few);
		await seedPlan(url, 'pushup');
		expect(await post(url, '/api/advice', { kind: 'review' })).toEqual(few);
		expect((await post(url, '/api/advice', { kind: 'session', minutes: 40 })).status).toBe(400);

		says(fake, [add('curl'), add('dip'), add('plank')]);
		const id = await ask(url, { kind: 'complete', minutes: 20 });
		await expect.poll(() => fake.calls().length).toBe(1);
		await new Promise((done) => setTimeout(done, 300));
		const { items, source } = await read(url, id);
		expect(source).toBe('claude');
		expect(items.map(({ exerciseId }) => exerciseId)).toEqual(['curl', 'dip', 'plank']);

		const patch = async (itemId: string, status: string) => {
			const response = await send(url, 'PATCH', `/api/advice/items/${itemId}`, { status });
			return { status: response.status, body: (await response.json()) as { plan: Plan } };
		};
		expect((await patch(items[0].id, 'open')).status).toBe(400);
		expect((await patch(randomUUID(), 'accepted')).status).toBe(404);
		expect((await patch(randomUUID(), 'dismissed')).status).toBe(404);
		expect((await patch(items[0].id, 'dismissed')).body.plan.items).toHaveLength(1);
		expect(await patch(items[0].id, 'accepted')).toEqual({ status: 409, body: { error: CHANGED } });
		expect((await patch(items[1].id, 'accepted')).body.plan.items).toHaveLength(2);

		const all = await post(url, `/api/advice/${id}/accept`);
		const { plan, added } = all.body as { plan: Plan; added: string[] };
		expect(plan.items.map(({ exerciseId }) => exerciseId)).toEqual(['pushup', 'dip', 'plank']);
		expect(added).toEqual(plan.items.slice(1).map((item) => item.id));
		expect(await post(url, `/api/advice/${id}/accept`)).toEqual(all);
		for (const path of ['accept', 'cancel']) {
			expect((await post(url, `/api/advice/${randomUUID()}/${path}`)).status).toBe(404);
		}
		expect(Object.keys(fake.calls()[0].env).filter((name) => name in FORBIDDEN)).toEqual([]);
	});

	test('no question and no answer changes the plan', async ({ server, fake }) => {
		const { url } = server;
		const ids = ['curl', 'plank', 'fullpushup'];
		await seedPlan(url, ...ids);
		const modes = ['answer', 'limit', 'signed_out', 'hang'] as const;
		for (const [i, mode] of modes.entries()) {
			if (mode === 'answer') says(fake, [add('rdl')]);
			else fake.next({ mode });
			const id = await ask(url, { kind: 'session' });
			expect(readPlanIds(server)).toEqual(ids);
			await expect.poll(() => fake.calls().length).toBe(i + 1);
			await new Promise((done) => setTimeout(done, 500));
			const { status } = await read(url, id);
			expect(status === 'cancelled').toBe(mode === 'hang');
			expect(readPlanIds(server)).toEqual(ids);
		}
	});

	test('one at a time, and cancelled', async ({ server: { url }, fake }) => {
		fake.next({ mode: 'hang' });
		const id = await ask(url, { kind: 'complete', minutes: 40 });
		await expect.poll(() => fake.calls().length).toBe(1);
		const busy = { status: 409, body: { error: 'Claude lucrează deja la o părere.' } };
		expect(await post(url, '/api/advice', { kind: 'complete', minutes: 40 })).toEqual(busy);
		expect(await post(url, '/api/claude/test')).toEqual(busy);
		expect(await read(url, id)).toMatchObject({ id, status: 'cancelled', source: 'rules' });
		await expect.poll(() => fake.calls()[0].pids.some(isRunning)).toBe(false);
	});

	test('a server that stops takes Claude with it', async ({ server, fake }) => {
		fake.next({ mode: 'hang' });
		const id = await ask(server.url, { kind: 'complete', minutes: 40 });
		await expect.poll(() => fake.calls().length).toBe(1);
		expect((await server.stop('SIGINT')).ms).toBeLessThan(5000);
		await expect.poll(() => fake.calls()[0].pids.some(isRunning)).toBe(false);
		await server.restart();
		expect(await read(server.url, id)).toMatchObject({
			status: 'failed',
			source: null,
			error: 'Serverul a repornit înainte să răspundă Claude.',
			items: []
		});
	});
});

/** What is offered for the day, on either page. */
const proposed = (page: Page) =>
	page.getByRole('list', { name: 'Exerciții propuse' }).locator('> li');
const again = (page: Page) => button(page, 'Cere altă propunere');
const button = (scope: Page | Locator, name: string | RegExp) =>
	scope.getByRole('button', { name, exact: true });
const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });
const storedPlan = async (page: Page, count: number) => {
	await open(page, '/plan');
	await expect(page.getByRole('list', { name: 'Exerciții', exact: true }).locator('> li')) //
		.toHaveCount(count);
};
const WAITING = 'Claude se gândește…';

test.describe('Sugestii', () => {
	async function propose(page: Page): Promise<void> {
		await open(page, '/plan');
		await button(page, 'Sugestii AI').tap();
	}

	test('from Azi: the question, the wait, the answer', async ({ page, context, fake }) => {
		await open(page, '/');
		// One way to Claude from here, not two.
		await expect(page.getByRole('link', { name: /Sugestii/ })).toHaveCount(0);
		await page.getByRole('link', { name: 'Planifică o sesiune' }).tap();
		await expect(page).toHaveURL('/plan');
		const minutes = page.getByRole('radiogroup', { name: 'Câte minute ai?' });
		await expectAccessible(page);

		says(fake, [add('lmdeadlift', { sets: 3, weightKg: 2.5 }), add('fullpushup')], 9000);
		await minutes.getByRole('radio', { name: '40' }).tap();
		await button(page, 'Sugestii AI').tap();
		const waiting = page.getByRole('status').filter({ hasText: WAITING });
		await expect(waiting).toBeVisible();
		await expect(page.getByRole('region', { name: 'Propunerea pentru azi' })).toBeFocused();
		await expectAccessible(page);
		await page.getByRole('link', { name: 'Azi', exact: true }).tap();
		await expect(page).toHaveURL('/');
		await page.getByRole('link', { name: 'Planifică o sesiune' }).tap();
		await expect(waiting).toBeVisible();
		await page.reload();
		await expect(waiting).toBeVisible();
		const second = await context.newPage();
		await open(second, '/plan');

		for (const one of [page, second]) {
			await expect(one.getByText('E o zi bună.')).toBeVisible({ timeout: 12_000 });
			await expect(proposed(one)).toHaveCount(2);
		}
		expect(JSON.parse(fake.calls()[0].stdin)).toMatchObject({ minutes: 40 });
		await expect(page.getByText(/^Durează cam \d+ min$/)).toBeVisible();
		await expect(proposed(page).nth(0)).toContainText(/3 × 8 · 2,5 kg/);
		await expect(proposed(page).nth(0)).toContainText('Motivul pentru lmdeadlift.');
		await expect(button(page, 'Acceptă Push-up')).toBeVisible();
		await expect(button(page, 'Nu Push-up')).toBeVisible();
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		const [yes, no] = [
			(await button(page, 'Acceptă Push-up').boundingBox())!,
			(await button(page, 'Nu Push-up').boundingBox())!
		];
		for (const { width, height } of [yes, no]) {
			expect(Math.min(width, height)).toBeGreaterThanOrEqual(48);
		}
		expect(no.x - (yes.x + yes.width)).toBeGreaterThanOrEqual(16);
		// What is left for the name.
		expect(yes.x - (await proposed(page).nth(1).boundingBox())!.x).toBeGreaterThan(160);
		await storedPlan(page, 0);
	});

	test('all at once, also when tapped twice', async ({ page, fake }) => {
		says(fake, [add('lmdeadlift'), add('fullpushup')]);
		await propose(page);
		await expect(proposed(page)).toHaveCount(2);
		await page.route('**/api/advice/*/accept', async (route) => {
			await new Promise((done) => setTimeout(done, 1000));
			await route.continue();
		});
		// The button doesn't listen in its first 700 ms.
		await page.waitForTimeout(800);
		await button(page, 'Acceptă tot și începe').dblclick();
		await page.waitForTimeout(750);
		await button(page, 'Acceptă tot și începe')
			.tap({ timeout: 200 })
			.catch(() => {});
		await expect(page).toHaveURL(/\/log\/.+exercise=lmdeadlift/);
		await expect(page.getByText('Exercițiul 1 din 2')).toBeVisible();
		await storedPlan(page, 2);
	});

	test('one by one', async ({ page, fake }) => {
		says(fake, [add('lmdeadlift'), add('fullpushup'), add('invented'), add('plank')]);
		await propose(page);
		await expect(proposed(page)).toHaveCount(3);
		await button(page, 'Acceptă Push-up').tap();
		await expect(proposed(page)).toHaveCount(2);
		await button(proposed(page).nth(0), /^Nu/).tap();
		await expect(proposed(page)).toHaveCount(1);
		await button(proposed(page).nth(0), /^Acceptă/).tap();
		await expect(proposed(page)).toHaveCount(0);
		await expect(button(page, 'Acceptă tot și începe')).toHaveCount(0);
		await storedPlan(page, 2);
	});

	test('nothing of it stays once its exercises are deleted from the plan', async ({
		page,
		fake
	}) => {
		says(fake, [add('lmdeadlift'), add('fullpushup')]);
		await propose(page);
		await button(page, 'Acceptă Push-up').tap();
		await expect(proposed(page)).toHaveCount(1);
		await button(proposed(page).nth(0), /^Acceptă/).tap();
		await expect(proposed(page)).toHaveCount(0);
		await button(page, 'Mai multe').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await storedPlan(page, 0);

		await open(page, '/');
		await page.getByRole('link', { name: 'Planifică o sesiune' }).tap();
		await expect(button(page, 'Sugestii AI')).toBeVisible();
		await expect(proposed(page)).toHaveCount(0);
		await expect(page.getByText('În plan')).toHaveCount(0);
		says(fake, [add('plank')]);
		await button(page, 'Sugestii AI').tap();
		await expect(proposed(page)).toHaveCount(1);
		await expect(proposed(page)).toContainText(/plank/i);
	});

	test('what was left undecided goes with the session, and comes back with it', async ({
		page,
		server,
		fake
	}) => {
		says(fake, [add('lmdeadlift'), add('fullpushup'), add('plank')]);
		await propose(page);
		await button(page, 'Acceptă Push-up').tap();
		await expect(proposed(page)).toHaveCount(2);
		await button(page, 'Mai multe').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await expect(proposed(page)).toHaveCount(0);
		await expect(button(page, 'Sugestii AI')).toBeVisible();
		await button(page, 'Anulează').tap();
		await expect(proposed(page)).toHaveCount(2);
		await storedPlan(page, 1);
		await button(page, 'Mai multe').tap();
		await page.getByRole('menuitem', { name: 'Șterge sesiunea' }).tap();
		await storedPlan(page, 0);
		await expect(button(page, 'Sugestii AI')).toBeVisible();
		await expect(proposed(page)).toHaveCount(0);
		// Nor does another plan bring it back.
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'), { readOnly: true });
		const { id } = db.prepare('SELECT id FROM plans WHERE day = ?').get(today()) as { id: string };
		db.close();
		await send(server.url, 'PUT', `/api/plans/${id}`, planOf(today(), [planItem('dip')]));
		await expect(button(page, 'Începe sesiunea')).toBeVisible();
		await expect(proposed(page)).toHaveCount(0);
	});

	test('a push to the right hides one everywhere, and "Anulează" brings it back', async ({
		page,
		server,
		fake
	}) => {
		const isHidden = () => {
			const db = new DatabaseSync(join(server.dataDir, 'homegym.db'), { readOnly: true });
			const row = db
				.prepare(`SELECT hidden FROM exercise_prefs WHERE exercise_id = 'fullpushup'`)
				.get();
			db.close();
			return row?.hidden ?? null;
		};
		says(fake, [add('lmdeadlift'), add('fullpushup'), add('plank')]);
		await propose(page);
		const row = proposed(page).filter({ hasText: 'Push-up' });
		await push(page, row, 0.2);
		await expect(proposed(page)).toHaveCount(3);
		expect(isHidden()).toBeNull();
		await push(page, row, -0.6);
		await expect(proposed(page)).toHaveCount(3);
		await push(page, row, 0.6);
		await expect(proposed(page)).toHaveCount(2);
		await expect.poll(isHidden).toBe(1);
		await expectAccessible(page);
		await button(page, 'Anulează').tap();
		await expect(proposed(page)).toHaveCount(3);
		await expect.poll(isHidden).toBe(0);

		await push(page, row, 0.6);
		await expect(proposed(page)).toHaveCount(2);
		await expect.poll(isHidden).toBe(1);
		await page.reload({ waitUntil: 'networkidle' });
		await expect(proposed(page)).toHaveCount(2);
		await page.waitForTimeout(800);
		await button(page, 'Acceptă tot și începe').tap();
		await expect(page.getByText('Exercițiul 1 din 2')).toBeVisible();
		expect(readPlanIds(server)).toEqual(['lmdeadlift', 'plank']);
		await open(page, '/exercitii?ascunse=1&q=push-up');
		await expect(page.locator('a[href="/exercitii/fullpushup"]')).toBeVisible();
	});

	test('with the last one hidden, another proposal can be asked for', async ({ page, fake }) => {
		says(fake, [add('fullpushup')]);
		await propose(page);
		await push(page, proposed(page).nth(0), 0.6);
		await expect(proposed(page)).toHaveCount(0);
		says(fake, [add('plank')]);
		await button(page, 'Sugestii AI').tap();
		await expect(proposed(page)).toHaveCount(1);
		const { hiddenByUser } = JSON.parse(fake.calls()[1].stdin) as { hiddenByUser: string[] };
		expect(hiddenByUser).toEqual(['Push-up']);
	});

	test('the old address leads to the session of today', async ({ page }) => {
		await open(page, '/completeaza');
		await expect(page).toHaveURL('/plan');
		await expect(button(page, 'Sugestii AI')).toBeVisible();
	});

	test('a proposal over a limit says so', async ({ page, server, fake }) => {
		await seedEntry(server.url, {
			exerciseId: 'fullpushup',
			startedAt: Date.now() - 60_000,
			sets: Array.from({ length: 9 }, () => ({ reps: 5 })),
			finished: true
		});
		says(fake, [add('dip', { sets: 1 }), add('floorpress', { sets: 3 })]);
		await propose(page);
		await expect(proposed(page)).toHaveCount(2);
		await expect(page.getByText(/^Pieptul are \d+(,5)? seturi azi, peste limita de 10\.$/)) //
			.toBeVisible();
	});

	test('a long word wraps', async ({ page, fake }) => {
		const word = 'x'.repeat(150);
		const items = [add('plank', { reason: word })];
		fake.next({ mode: 'answer', delayMs: 0, output: { verdict: word, items } });
		await page.setViewportSize({ width: 360, height: 640 });
		await propose(page);
		await expect(proposed(page)).toHaveCount(1);
		await expectNoSidewaysScroll(page);
	});

	test('the rules, instead of waiting', async ({ page, fake }) => {
		fake.next({ mode: 'hang' });
		await propose(page);
		await expect(page.getByText(WAITING)).toBeVisible();
		await expectAccessible(page);
		await page.waitForTimeout(800);
		await button(page, 'Nu mai aștepta').tap();
		await expect(page.getByRole('heading', { name: 'Propunerea aplicației' })).toBeVisible();
		expect(await proposed(page).count()).toBeGreaterThan(0);
		await expect(proposed(page).nth(0)).toContainText('sub ținta de 10.');
		await expect.poll(() => fake.calls()[0]?.pids.some(isRunning) ?? false).toBe(false);
		await expectAccessible(page);
		await expect(again(page)).toBeVisible();
	});

	test('not signed in, and the limit reached: why, and the rules', async ({ page, fake }) => {
		await open(page, '/plan');
		for (const [mode, sentence] of [
			[
				'signed_out',
				'Claude nu e conectat pe calculatorul pe care rulează aplicația. Deschide Claude Code acolo și intră în cont.'
			],
			['limit', 'Ai atins limita planului tău Claude. Încearcă mai târziu.']
		] as const) {
			fake.next({ mode });
			await (mode === 'signed_out' ? button(page, 'Sugestii AI') : again(page)).tap();
			await expect(page.getByText(sentence)).toBeVisible();
			await expect(page.getByRole('heading', { name: 'Propunerea aplicației' })).toBeVisible();
			await expect(proposed(page)).not.toHaveCount(0);
			await expectAccessible(page);
		}
	});

	test('nothing to propose is said kindly', async ({ page, server, fake }) => {
		fake.next({ mode: 'limit' });
		const limits = { weekAim: 1, dayMax: 1 };
		expect((await patch(server.url, '/api/settings', { limits })).ok).toBe(true);
		// Without it nothing trains the neck.
		await patch(server.url, '/api/equipment/neckstrap', { owned: false });
		await propose(page);
		await expect(
			page.getByText('Nu am găsit un exercițiu potrivit pentru timpul și limitele de azi.')
		).toBeVisible();
		await expect(button(page, 'Acceptă tot și începe')).toHaveCount(0);

		const ids = [
			'fullpushup',
			'bbrow',
			'bbpushpress',
			'curl',
			'skull',
			'wristcurl',
			'plank',
			'dbsquat'
		];
		for (const exerciseId of [...ids, 'rdl', 'hipthrust', 'calfraise']) {
			await seedEntry(server.url, {
				exerciseId,
				startedAt: Date.now() - 26 * 60 * 60_000,
				sets: [{ reps: 5 }, { reps: 5 }],
				finished: true
			});
		}
		await again(page).tap();
		await expect(
			page.getByText('Săptămâna asta ai lucrat destul fiecare mușchi. Odihna e și ea antrenament.')
		).toBeVisible();
		await expect(button(page, 'Acceptă tot și începe')).toHaveCount(0);
		await expectAccessible(page);
	});

	test('after a restart, and on the next day', async ({ page, server, fake }) => {
		fake.next({ mode: 'hang' });
		await propose(page);
		await expect(page.getByText(WAITING)).toBeVisible();
		await expect.poll(() => fake.calls().length).toBe(1);
		await server.restart();
		await expect(page.getByText('Serverul a repornit înainte să răspundă Claude.')).toBeVisible({
			timeout: 15_000
		});
		await expect(proposed(page)).toHaveCount(0);
		await expect(again(page)).toBeVisible();

		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
		db.exec("UPDATE advice SET day = '2020-01-01'");
		db.close();
		await page.reload({ waitUntil: 'networkidle' });
		await expect(button(page, 'Sugestii AI')).toBeVisible();
	});
});

test.describe('Planifică sesiunea', () => {
	const plan = (page: Page) => button(page, 'Sugestii AI');
	const all = (page: Page) => button(page, 'Acceptă tot și începe');
	const plus = (page: Page) => page.getByRole('link', { name: 'Adaugă exerciții' });
	const asked = (fake: FakeClaude, call = 0) =>
		JSON.parse(fake.calls()[call].stdin) as { minutes: number; plan: { id: string }[] };

	test('a whole session for the minutes chosen, accepted at once', async ({ page, fake }) => {
		await open(page, '/plan');
		await expect(plus(page)).toBeVisible();
		await expectAccessible(page);
		await page.getByRole('radio', { name: '40' }).tap();
		says(fake, [add('rope'), add('lmdeadlift'), add('fullpushup')], 1500);
		await plan(page).tap();
		await expect(page.getByText(WAITING)).toBeVisible();
		await expect(page.getByRole('region', { name: 'Propunerea pentru azi' })).toBeFocused();
		await expect(plan(page)).toHaveCount(0);
		await expect(plus(page)).toBeVisible();
		await expect(proposed(page)).toHaveCount(3);
		expect(asked(fake)).toMatchObject({ minutes: 40, plan: [] });
		await expect(plus(page)).toHaveCount(0);
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await page.waitForTimeout(800);
		await all(page).tap();
		await expect(page).toHaveURL(/\/log\/.+exercise=rope/);
		await expect(page.getByText('Exercițiul 1 din 3')).toBeVisible();
		await storedPlan(page, 3);
		await expect(proposed(page)).toHaveCount(0);
		await expect(page.getByRole('radio', { name: '40' })).toBeChecked();
	});

	test('around what the plan has, one by one', async ({ page, server, fake }) => {
		await seedPlan(server.url, 'dip');
		says(fake, [add('rope', { withExerciseId: 'dip' }), add('trxrow'), add('plank')]);
		await open(page, '/plan');
		await expect(button(page, 'Începe sesiunea')).toBeVisible();
		// One exercise is too little for an opinion, so that suggestions are offered.
		await expect(plan(page)).toBeVisible();
		await send(server.url, 'POST', '/api/advice', { kind: 'session' });
		await expect(proposed(page)).toHaveCount(3);
		expect(asked(fake).plan.map(({ id }) => id)).toEqual(['dip']);
		await expect(proposed(page).nth(0)).toContainText(/înainte de .*dip/i);
		await expect(button(page, 'Începe sesiunea')).toHaveCount(0);
		await expect(all(page)).toBeVisible();

		const rows = page.getByRole('list', { name: 'Exerciții', exact: true }).locator('> li');
		await button(proposed(page).nth(0), /^Acceptă/).tap();
		await expect(rows).toHaveCount(2);
		await expect(rows.nth(1)).toContainText(/dip/i);
		await expect(proposed(page)).toHaveCount(2);
		await button(proposed(page).nth(0), /^Nu/).tap();
		await expect(proposed(page)).toHaveCount(1);
		await button(proposed(page).nth(0), /^Nu/).tap();
		await expect(proposed(page)).toHaveCount(0);
		await expect(button(page, 'Începe sesiunea')).toBeVisible();
		await expect(plus(page)).toBeVisible();
		await expect(plan(page)).toHaveCount(0);
	});

	test('without a limit it is for an hour; too long says so; another one', async ({
		page,
		fake
	}) => {
		const tooLong = page.getByText(/^Planul ține cam \d+ min, mai mult decât cele \d+ alese\.$/);
		await open(page, '/plan');
		await page.getByRole('radio', { name: 'Fără limită' }).tap();
		says(fake, [add('fullpushup')]);
		await plan(page).tap();
		await expect(proposed(page)).toHaveCount(1);
		expect(asked(fake).minutes).toBe(60);
		await expect(tooLong).toHaveCount(0);
		await page.getByRole('radio', { name: '20' }).tap();
		says(fake, [add('lmdeadlift', { sets: 6 }), add('trxrow', { sets: 6 })]);
		await again(page).tap();
		await expect(proposed(page)).toHaveCount(2);
		expect(asked(fake, 1).minutes).toBe(20);
		await expect(tooLong).toContainText('cele 20 alese');
		await button(page, 'Ascunde').tap();
		await expect(proposed(page)).toHaveCount(0);
		await expect(plan(page)).toBeVisible();
	});

	test('without Claude the rules answer, on the same page', async ({ page, fake }) => {
		fake.next({ mode: 'limit' });
		await open(page, '/plan');
		await plan(page).tap();
		await expect(
			page.getByText('Ai atins limita planului tău Claude. Încearcă mai târziu.')
		).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Propunerea aplicației' })).toBeVisible();
		await expect(proposed(page)).not.toHaveCount(0);
		await page.waitForTimeout(800);
		await all(page).tap();
		await expect(page).toHaveURL(/\/log\//);
	});
});

test.describe('Cere părerea lui Claude', () => {
	const ask = (page: Page) => button(page, 'Cere părerea lui Claude');
	const changes = (page: Page) =>
		page.getByRole('list', { name: 'Schimbări propuse' }).locator('> li');
	const rows = (page: Page) =>
		page.getByRole('list', { name: 'Exerciții', exact: true }).locator('> li');
	const card = (page: Page) => page.getByRole('region', { name: 'Părerea despre plan' });

	test('only for two exercises or more; changes come one by one', async ({
		page,
		server,
		fake
	}) => {
		const plan = await seedPlan(server.url, 'dip');
		await open(page, '/plan');
		await expect(button(page, 'Începe sesiunea')).toBeVisible();
		await expect(ask(page)).toHaveCount(0);
		const ids = ['dip', 'fullpushup', 'floorpress'];
		const items = [...plan.items, ...ids.slice(1).map((id) => planItem(id))];
		await send(server.url, 'PUT', `/api/plans/${plan.id}`, planOf(today(), items));
		await expect(ask(page)).toBeVisible();

		says(
			fake,
			[
				add('trxrow'),
				change('swap', 'dip', { withExerciseId: 'dbgoblet' }),
				change('move', 'floorpress', { withExerciseId: 'fullpushup' })
			],
			1000
		);
		await ask(page).tap();
		await expect(page.getByText(WAITING)).toBeVisible();
		await expect(button(page, 'Începe sesiunea')).toBeVisible();
		await expect(ask(page)).toHaveCount(0);
		await expectAccessible(page);
		await expect(changes(page)).toHaveCount(3);
		await expect(card(page)).toContainText('E o zi bună.');
		await expect(changes(page).nth(0)).toContainText('Adaugă TRX row');
		await expect(changes(page).nth(1)).toContainText(/Schimbă .+ cu .+goblet/);
		await expect(changes(page).nth(2)).toContainText('Mută Barbell floor press înainte de Push-up');
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);

		await button(changes(page).nth(2), /^Acceptă/).tap();
		await expect(rows(page).nth(1)).toContainText('Barbell floor press');
		await expect(changes(page)).toHaveCount(2);
		await button(changes(page).nth(0), /^Acceptă/).tap();
		await expect(rows(page)).toHaveCount(4);
		await expect(rows(page).nth(3)).toContainText('TRX row');
		await expect(changes(page)).toHaveCount(1);

		await button(page, 'Ascunde').tap();
		await expect(card(page)).toHaveCount(0);
		await expect(ask(page)).toBeVisible();
		await page.reload({ waitUntil: 'networkidle' });
		await expect(card(page)).toHaveCount(0);
		await expect(rows(page)).toHaveCount(4);
	});

	for (const reducedMotion of ['no-preference', 'reduce'] as const) {
		test(`with a long plan the card comes into view, motion: ${reducedMotion}`, async ({
			page,
			server,
			fake
		}) => {
			await page.emulateMedia({ reducedMotion });
			await page.setViewportSize({ width: 390, height: 500 });
			const ids = [
				'dip',
				'fullpushup',
				'floorpress',
				'bbrow',
				'bbpushpress',
				'curl',
				'plank',
				'dbsquat'
			];
			await seedPlan(server.url, ...ids);
			await open(page, '/plan');
			says(fake, [add('trxrow')], 3000);
			await ask(page).tap();
			await expect(page.getByText(WAITING)).toBeInViewport({ ratio: 1 });
			await expect(card(page)).toBeFocused();
			await page.waitForTimeout(1000);
			await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
			await expect(card(page)).not.toBeInViewport();
			await expect(changes(page)).toHaveCount(1);
			await expect(page.getByText('E o zi bună.')).toBeInViewport({ ratio: 1 });
		});
	}

	test('a change of sets right before and after an accept stays', async ({
		page,
		server,
		fake
	}) => {
		await seedPlan(server.url, 'fullpushup', 'floorpress');
		says(fake, [add('trxrow')]);
		await open(page, '/plan');
		await ask(page).tap();
		await expect(changes(page)).toHaveCount(1);
		await page.route('**/api/**', async (route) => {
			if (route.request().method() !== 'GET') await new Promise((done) => setTimeout(done, 1000));
			await route.continue();
		});
		const more = async (name: RegExp) => {
			await page
				.getByRole('list', { name: 'Exerciții', exact: true })
				.getByRole('button', { name })
				.first()
				.tap();
			const drawer = page.getByRole('dialog');
			await button(drawer, 'Crește').tap();
			await button(drawer, 'Închide').tap();
			await expect(drawer).toHaveCount(0);
		};
		await more(/^Push-up/);
		await button(page, 'Acceptă TRX row').tap();
		await more(/^Barbell floor press/);
		await expect(rows(page)).toHaveCount(3);
		await page.waitForTimeout(4000);
		await page.reload({ waitUntil: 'networkidle' });
		await expect(rows(page)).toHaveCount(3);
		await expect(rows(page).nth(0)).toContainText('4 × 5–8');
		await expect(rows(page).nth(1)).toContainText('4 × 5–8');
	});

	test('a change that no longer fits goes away', async ({ page, server, fake }) => {
		const plan = await seedPlan(server.url, 'dip', 'fullpushup', 'floorpress');
		says(fake, [change('remove', 'dip')]);
		await open(page, '/plan');
		await ask(page).tap();
		await expect(changes(page)).toHaveCount(1);
		const items = plan.items.slice(1);
		await send(server.url, 'PUT', `/api/plans/${plan.id}`, planOf(today(), items));
		await expect(rows(page)).toHaveCount(2);
		await button(changes(page).nth(0), /^Acceptă/).tap();
		await expect(
			page
				.getByRole('region', { name: /Notificări/ })
				.getByText('Planul s-a schimbat. Propunerea nu se mai potrivește.')
		).toBeVisible();
		await expect(changes(page)).toHaveCount(0);
		await expect(rows(page)).toHaveCount(2);
	});

	test('without an answer the rules speak', async ({ page, server, fake }) => {
		await seedPlan(server.url, 'fullpushup', 'trxrow');
		fake.next({ mode: 'offline' });
		await open(page, '/plan');
		await ask(page).tap();
		await expect(card(page)).toContainText(
			'Aplicația nu ajunge la Claude. Verifică internetul de la calculatorul pe care rulează.'
		);
		await expect(card(page)).toContainText('Verificările aplicației:');
		await expect(card(page)).toContainText('Regulile nu văd nicio problemă.');
		await expectAccessible(page);

		await button(page, 'Ascunde').tap();
		fake.next({ mode: 'hang' });
		await ask(page).tap();
		await expect(page.getByText(WAITING)).toBeVisible();
		await page.waitForTimeout(800);
		await button(page, 'Nu mai aștepta').tap();
		await expect(card(page)).toContainText('Verificările aplicației:');
		await expect(card(page)).not.toContainText('Aplicația nu ajunge');
	});

	test('logging goes on while Claude thinks', async ({ page, server, fake }) => {
		await seedPlan(server.url, 'fullpushup', 'trxrow');
		fake.next({ mode: 'hang' });
		await open(page, '/plan');
		await ask(page).tap();
		await expect(page.getByText(WAITING)).toBeVisible();
		await button(page, 'Începe sesiunea').tap();
		await expect(page).toHaveURL(/exercise=fullpushup/);
		await pressMain(page, 'Start');
		await pressMain(page, 'Stop');
		await pick(page, 'Repetări la setul 1', '7');
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'), { readOnly: true });
		await expect.poll(() => db.prepare('SELECT reps FROM sets').all()).toEqual([{ reps: 7 }]);
		db.close();
	});
});
