import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Locator, Page } from '@playwright/test';
import { addDays, dayOf } from '../../src/lib/domain/day';
import type { Plan, PlanItem } from '../../src/lib/domain/plan';
import { expect, test } from './fixtures';
import {
	expectAccessible,
	expectNoSidewaysScroll,
	pick,
	planItem,
	planOf,
	seedEntry,
	send,
	type Server
} from './helpers';

const today = () => dayOf(Date.now(), 'Europe/Bucharest');
const item = planItem;
const ofToday = (...items: PlanItem[]) => planOf(today(), items);

/** Not the hidden text that is read out. */
const toast = (page: Page, text: string) =>
	page.getByRole('region', { name: 'Notificări' }).getByText(text);

async function put(server: Server, id: string, body: object) {
	const response = await send(server.url, 'PUT', `/api/plans/${id}`, body);
	return { status: response.status, body: (await response.json()) as unknown };
}

test.describe('the API of plans', () => {
	test.skip(({ viewport }) => viewport!.width >= 768, 'nothing here depends on the screen');

	test('stores a plan and a favourite whole', async ({ server }) => {
		const id = randomUUID();
		const plan = ofToday(
			item('bench', { weightG: 40_000 }),
			item('plank', { targetLow: 30, targetHigh: 45 }),
			item('walk', { sets: 1, targetLow: 1200, targetHigh: 3600 })
		);
		const answer = await put(server, id, plan);
		expect(answer).toEqual({
			status: 200,
			body: { ...plan, id, createdAt: expect.any(Number), updatedAt: expect.any(Number) }
		});
		const favourite = { ...plan, day: null, name: '  Spate și piept ', minutes: null, items: [] };
		expect(await put(server, randomUUID(), favourite)).toMatchObject({
			status: 200,
			body: { day: null, name: 'Spate și piept', minutes: null }
		});
	});

	test('refuses what makes no sense', async ({ server }) => {
		const good = ofToday(item('bench'));
		const withItem = (fields: object, exerciseId = 'bench') => ({
			...good,
			items: [{ ...item(exerciseId), ...fields }]
		});
		const seconds = (targetLow: number, targetHigh: number) =>
			withItem({ targetLow, targetHigh }, 'plank');
		const name = (text: string) => ({ ...good, day: null, name: text });
		const bad: Record<string, object> = {
			'a day and a name': { ...good, name: 'Spate' },
			'neither a day nor a name': { ...good, day: null },
			'a day that does not exist': { ...good, day: '2026-02-30' },
			'an empty name': name('   '),
			'a long name': name('a'.repeat(41)),
			'0 sets': withItem({ sets: 0 }),
			'11 sets': withItem({ sets: 11 }),
			'0 reps': withItem({ targetLow: 0 }),
			'41 reps': withItem({ targetHigh: 41 }),
			'4 seconds': seconds(4, 30),
			'14401 seconds': seconds(30, 14_401),
			'low over high': withItem({ targetLow: 9 }),
			'a negative weight': withItem({ weightG: -1 }),
			'too much weight': withItem({ weightG: 500_001 }),
			'0 minutes': { ...good, minutes: 0 },
			'601 minutes': { ...good, minutes: 601 },
			'half minutes': { ...good, minutes: 1.5 },
			'an unknown field': { ...good, other: 1 },
			'an unknown field of an item': withItem({ other: 1 }),
			'an item without a real id': withItem({ id: 'one' }),
			'an unknown exercise': withItem({ exerciseId: 'gone' })
		};
		for (const [what, body] of Object.entries(bad)) {
			expect(await put(server, randomUUID(), body), what).toEqual({
				status: 400,
				body: { error: expect.any(String) }
			});
		}
		expect((await put(server, 'one', good)).status).toBe(400);
		for (const body of [
			good,
			name('a'.repeat(40)),
			{ ...name('b'), items: [item('squat', { sets: 10, targetLow: 1, targetHigh: 40 })] },
			{ ...name('c'), items: [item('plank', { targetLow: 5, targetHigh: 14_400 })] }
		]) {
			const items = body.items.map((one) => ({ ...one, id: randomUUID() }));
			expect((await put(server, randomUUID(), { ...body, items })).status).toBe(200);
		}
	});

	test('a second plan, and a day that is over, get the one of today', async ({ server }) => {
		const first = await put(server, randomUUID(), ofToday(item('bench')));
		const plan = first.body as Plan;
		expect(await put(server, randomUUID(), ofToday(item('squat')))).toEqual({
			status: 409,
			body: { error: 'Ai deja un plan pentru azi, făcut pe alt ecran.', plan }
		});
		const yesterday = { ...ofToday(), day: addDays(today(), -1) };
		expect(await put(server, randomUUID(), yesterday)).toEqual({
			status: 409,
			body: { error: 'Ziua planului s-a încheiat.', plan }
		});
	});

	test('deletes a plan, and says when there is none', async ({ server }) => {
		const id = randomUUID();
		await put(server, id, ofToday());
		const remove = async (path: string) => (await send(server.url, 'DELETE', path)).status;
		expect(await remove(`/api/plans/${id}`)).toBe(200);
		expect(await remove(`/api/plans/${randomUUID()}`)).toBe(404);
		expect((await put(server, randomUUID(), ofToday())).status).toBe(200);
	});

	test('a write tells the other pages', async ({ page, server }) => {
		await page.goto('/', { waitUntil: 'networkidle' });
		const heard = () =>
			page.evaluate(() => {
				const events = new EventSource('/api/events');
				const changed = new Promise<void>((done) =>
					events.addEventListener('changed', () => done())
				);
				Object.assign(window, { changed });
				return new Promise<void>((done) => events.addEventListener('open', () => done()));
			});
		const told = () =>
			page.evaluate(() =>
				Promise.race([
					(window as unknown as { changed: Promise<void> }).changed.then(() => true),
					new Promise<boolean>((done) => setTimeout(() => done(false), 3000))
				])
			);
		const id = randomUUID();
		await heard();
		await put(server, id, ofToday());
		expect(await told()).toBe(true);
		await heard();
		await send(server.url, 'DELETE', `/api/plans/${id}`);
		expect(await told()).toBe(true);
	});
});

test.describe('the page of the plan', () => {
	test.setTimeout(60_000);

	const button = (scope: Page | Locator, name: string | RegExp) =>
		scope.getByRole('button', { name, exact: true });
	const rows = (page: Page) => page.getByRole('list', { name: 'Exerciții' }).locator(':scope > li');
	const drawer = (page: Page, name: string) => page.getByRole('dialog', { name });
	const names = (page: Page) =>
		rows(page).evaluateAll((all) => all.map((row) => row.querySelector('[lang=en]')!.textContent));
	const open = (page: Page, path = '/plan') => page.goto(path, { waitUntil: 'networkidle' });

	function stored(server: Server): Plan | null {
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'), { readOnly: true });
		const found = db
			.prepare('SELECT id, day, minutes FROM plans WHERE day IS NOT NULL ORDER BY day DESC')
			.get();
		const items = db
			.prepare('SELECT * FROM plan_items WHERE plan_id = ? ORDER BY position')
			.all(found?.id ?? null);
		db.close();
		return found
			? ({
					...found,
					items: items.map((one) => ({ exerciseId: one.exercise_id, sets: one.sets }))
				} as unknown as Plan)
			: null;
	}
	const storedIds = (server: Server) =>
		stored(server)?.items.map(({ exerciseId }) => exerciseId) ?? null;

	async function seed(server: Server, ...items: PlanItem[]): Promise<string> {
		const id = randomUUID();
		expect((await put(server, id, ofToday(...items))).status).toBe(200);
		return id;
	}

	test('from Azi: empty, then what was picked, in its order', async ({ page, server }) => {
		await open(page, '/');
		await page.getByRole('link', { name: 'Planifică o sesiune' }).tap();
		await expect(page).toHaveURL('/plan');
		await expect(button(page, 'Planifică sesiunea cu Claude')).toHaveText('Planifică');
		await expectAccessible(page);
		expect(stored(server)).toBeNull();

		await page.getByRole('link', { name: 'Adaugă exerciții' }).tap();
		await expect(page).toHaveURL('/plan/adauga');
		await expect(button(page, /^Adaugă/)).toHaveCount(0);
		await button(page, 'Z bar curl Biceps').first().tap();
		await expect(button(page, 'Adaugă un exercițiu')).toBeVisible();
		await button(page, 'Push-up Piept').first().tap();
		await expectAccessible(page);
		expect(stored(server)).toBeNull();
		await button(page, 'Adaugă 2 exerciții').tap();
		await expect(page).toHaveURL('/plan');
		await expect(rows(page)).toHaveText([/Z bar curl\s*3 × 10 · 7,5 kg/, /Push-up\s*3 × 5–10/]);
		await expect(page.getByText('Durează cam 10 min')).toBeVisible();
		expect(storedIds(server)).toEqual(['curl', 'fullpushup']);

		await page.getByRole('link', { name: 'Adaugă exerciții' }).tap();
		await expect(page).toHaveURL('/plan/adauga');
		await expect(button(page, 'Knee push-up Piept')).toBeVisible();
		await expect(button(page, 'Push-up Piept')).toHaveCount(0);
		await button(page, 'Forearm plank Abdomen și trunchi').tap();
		await button(page, 'Adaugă un exercițiu').tap();
		await expect(rows(page)).toHaveCount(3);
		await page.goBack();
		await expect(page).not.toHaveURL('/plan/adauga');
		await expect(button(page, /^Adaugă \d/)).toHaveCount(0);
	});

	test('the minutes, and how long it takes', async ({ page, server }) => {
		await seed(server, item('fullpushup', { targetHigh: 10 }), item('curl', { targetLow: 8 }));
		await open(page);
		const minutes = page.getByRole('radiogroup', { name: 'Câte minute ai?' });
		await expect(minutes.getByRole('radio')).toHaveText(['20', '40', '60', '90', 'Fără limită']);
		await expect(minutes.getByRole('radio', { name: '60' })).toBeChecked();
		await expect(page.getByText(/^Durează cam \d+ min$/)).toBeVisible();
		await minutes.getByRole('radio', { name: 'Fără limită' }).tap();
		await expect.poll(() => stored(server)?.minutes).toBeNull();
		await page.reload({ waitUntil: 'networkidle' });
		await expect(minutes.getByRole('radio', { name: 'Fără limită' })).toBeChecked();
	});

	test('the drawer of an exercise changes it', async ({ page, server }) => {
		await seed(
			server,
			item('floorpress', { targetLow: 6, weightG: 40_000 }),
			item('fullpushup', { targetHigh: 10 })
		);
		await open(page);
		await button(rows(page).nth(0), /^Barbell floor press/).tap();
		const press = drawer(page, 'Barbell floor press');
		await expect(press).toBeVisible();
		await expectAccessible(page);
		for (let n = 0; n < 3; n++) await button(press, 'Crește').tap();
		await pick(page, 'De la', '9', press);
		await pick(page, 'Greutate', '45 kg', press);
		// Past the other end, which goes along.
		await expect(
			press.getByRole('listbox', { name: 'Până la' }).getByRole('option', { selected: true })
		).toHaveText('9');
		await button(press, 'Închide').tap();
		await expect(rows(page).nth(0)).toContainText('6 × 9 · 45 kg');
		await expect.poll(() => stored(server)?.items[0].sets).toBe(6);

		await button(rows(page).nth(1), /^Push-up/).tap();
		const pushup = drawer(page, 'Push-up');
		await expect(pushup.getByRole('listbox')).toHaveCount(2);
		await expect(button(pushup, /Mută|Schimbă/)).toHaveCount(0);
		await button(page.getByRole('dialog'), 'Închide').tap();
		await button(page, 'Mută Push-up').press('ArrowUp');
		expect(await names(page)).toEqual(['Push-up', 'Barbell floor press']);
		await button(rows(page).nth(0), /^Push-up/).tap();
		await button(pushup, 'Scoate din plan').tap();
		await expect(rows(page)).toHaveCount(1);
		await expect(toast(page, 'Am scos Push-up.')).toBeVisible();
		await expect.poll(() => storedIds(server)).toEqual(['floorpress']);
		await button(page, 'Anulează').tap();
		await expect(rows(page)).toHaveCount(2);
		expect(await names(page)).toEqual(['Push-up', 'Barbell floor press']);
		await expect.poll(() => storedIds(server)).toEqual(['fullpushup', 'floorpress']);
	});

	test('an undo left on screen changes nothing on another page', async ({ page, server }) => {
		await seed(server, item('fullpushup'), item('curl', { targetLow: 8 }));
		await open(page);
		await button(rows(page).nth(0), /^Push-up/).tap();
		await button(drawer(page, 'Push-up'), 'Scoate din plan').tap();
		await expect(button(page, 'Anulează')).toBeVisible();
		await page.getByRole('link', { name: 'Adaugă exerciții' }).tap();
		await expect(page).toHaveURL('/plan/adauga');
		await expect(button(page, 'Anulează')).toHaveCount(0);
	});

	test('warnings come with the tap, before the laptop answers', async ({ page, server }) => {
		await seed(server, item('floorpress'), item('fullpushup'), item('bbpushpress'), item('bbrow'));
		await open(page);
		await page.route('**/api/plans/*', async (route) => {
			await new Promise((done) => setTimeout(done, 3000));
			await route.continue();
		});
		const onlyPush = page.getByText('Ai numai împingeri. Adaugă și un exercițiu de tras.');
		await expect(onlyPush).toHaveCount(0);
		await button(rows(page).nth(3), /^Barbell bent-over row/).tap();
		await button(drawer(page, 'Barbell bent-over row'), 'Scoate din plan').tap();
		await expect(onlyPush).toBeVisible({ timeout: 1000 });
		await expect(rows(page).filter({ has: onlyPush })).toHaveCount(0);
		await button(page, 'Anulează').tap();
		await expect(onlyPush).toHaveCount(0, { timeout: 1000 });
	});

	test('a warning about one exercise stands in its row', async ({ page, server }) => {
		await seed(server, item('fullpushup'), item('squat', { weightG: 41_000 }));
		await open(page);
		await expect(rows(page).nth(1)).toContainText('Pentru Barbell back squat îți lipsește: Rack.');
		await expect(rows(page).nth(0)).not.toContainText('lipsește');
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await button(rows(page).nth(1), /^Barbell back squat/).tap();
		await expect(drawer(page, 'Barbell back squat')).toBeVisible();
		await expectNoSidewaysScroll(page);
		await open(page, '/plan/adauga');
		await expectNoSidewaysScroll(page);
	});

	test('two pages show the same plan', async ({ page, context, server }) => {
		await seed(server, item('fullpushup'), item('curl', { targetLow: 8 }));
		await open(page);
		const second = await context.newPage();
		await open(second);
		await expect(rows(second)).toHaveCount(2);
		await button(rows(page).nth(0), /^Push-up/).tap();
		await button(drawer(page, 'Push-up'), 'Crește').tap();
		await expect(rows(second).nth(0)).toContainText('4 × 5–8', { timeout: 3000 });
		await page.reload({ waitUntil: 'networkidle' });
		await expect(rows(page).nth(0)).toContainText('4 × 5–8');
	});

	test('without the laptop a change comes back', async ({ page, server }) => {
		await seed(server, item('fullpushup'));
		await open(page);
		await button(rows(page).nth(0), /^Push-up/).tap();
		await server.stop();
		await button(drawer(page, 'Push-up'), 'Crește').tap();
		await expect(toast(page, 'Aplicația nu răspunde. Planul nu s-a schimbat.')).toBeVisible();
		await expect(rows(page).nth(0)).toContainText('3 × 5–8');
	});

	test('the day ends while the page is open', async ({ page, server }) => {
		const id = await seed(server, item('fullpushup'));
		await open(page);
		await server.stop();
		const file = join(server.dataDir, 'homegym.db');
		const db = new DatabaseSync(file);
		db.prepare('UPDATE plans SET day = ? WHERE id = ?').run(addDays(today(), -1), id);
		db.close();
		await server.restart();
		await expect(rows(page)).toHaveCount(1);
		await button(rows(page).nth(0), /^Push-up/).tap();
		await button(drawer(page, 'Push-up'), 'Crește').tap();
		await expect(toast(page, 'Ziua planului s-a încheiat.')).toBeVisible();
		await expect(rows(page)).toHaveCount(0);
		await expect(drawer(page, 'Push-up')).toHaveCount(0);
		expect(stored(server)).toMatchObject({ day: addDays(today(), -1), items: [{ sets: 3 }] });
	});
});

test.describe('favourites', () => {
	test.setTimeout(60_000);

	const button = (scope: Page | Locator, name: string | RegExp) =>
		scope.getByRole('button', { name, exact: true });
	const rows = (page: Page) => page.getByRole('list', { name: 'Exerciții' }).locator(':scope > li');
	const favourites = (page: Page) =>
		page.getByRole('list', { name: 'Favorite' }).locator(':scope > li');
	const open = (page: Page, path = '/plan') => page.goto(path, { waitUntil: 'networkidle' });
	const favourite = (name: string, ...items: PlanItem[]) => ({
		...ofToday(...items),
		day: null,
		name
	});
	function edit(server: Server, sql: string, ...values: string[]): void {
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
		db.prepare(sql).run(...values);
		db.close();
	}
	const read = (server: Server, sql: string) => {
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'), { readOnly: true });
		const found = db.prepare(sql).all();
		db.close();
		return found;
	};
	const ITEMS = (whose: string) =>
		`SELECT i.id, exercise_id, sets, weight_g FROM plan_items i JOIN plans p ON p.id = plan_id
		 WHERE p.day IS ${whose} AND p.deleted_at IS NULL ORDER BY position`;

	test('saved from today, used again the next day', async ({ page, server }) => {
		const id = randomUUID();
		await put(server, id, {
			...ofToday(item('floorpress', { sets: 4, weightG: 40_000 }), item('fullpushup')),
			minutes: 20
		});
		await open(page);
		await expect(page.getByRole('link', { name: 'Din favorite' })).toHaveCount(0);
		await button(page, 'Mai multe').tap();
		await page.getByRole('menuitem', { name: 'Salvează ca favorită' }).tap();
		const dialog = page.getByRole('dialog', { name: 'Salvează ca favorită' });
		const name = dialog.getByRole('textbox', { name: 'Nume' });
		await expect(name).toHaveAttribute('maxlength', '40');
		await expectAccessible(page);
		await name.fill('  ');
		await name.press('Enter');
		await expect(dialog.getByText('Dă-i un nume.')).toBeVisible();
		await name.fill('Împins');
		await name.press('Enter');
		await expect(dialog).toHaveCount(0);
		await expect(toast(page, 'Am salvat planul.')).toBeVisible();

		await button(rows(page).nth(1), /^Push-up/).tap();
		await button(page.getByRole('dialog'), 'Scoate din plan').tap();
		await expect.poll(() => read(server, ITEMS('NOT NULL')).length).toBe(1);
		const saved = read(server, ITEMS('NULL'));
		expect(saved).toMatchObject([
			{ exercise_id: 'floorpress', sets: 4, weight_g: 40_000 },
			{ exercise_id: 'fullpushup', sets: 3, weight_g: null }
		]);

		await open(page, '/plan/favorite');
		await expect(favourites(page)).toHaveCount(1);
		await expect(button(page, /^Folosește azi/)).toHaveCount(0);

		edit(server, 'UPDATE plans SET day = ? WHERE id = ?', addDays(today(), -1), id);
		await open(page);
		await page.getByRole('link', { name: 'Din favorite' }).tap();
		await expect(page).toHaveURL('/plan/favorite');
		await expect(favourites(page)).toHaveText([/Împins\s*2 exerciții · cam \d+ min/]);
		await expectAccessible(page);
		await button(page, /^Folosește azi/).tap();
		await expect(page).toHaveURL('/plan');
		await expect(rows(page)).toHaveText([/4 × 5–8 · 40 kg/, /Push-up/]);
		await expect(page.getByRole('radio', { name: '20' })).toBeChecked();
		const used = read(
			server,
			`${ITEMS('NOT NULL').replace('WHERE', `WHERE p.day = '${today()}' AND`)}`
		);
		expect(used).toHaveLength(2);
		const ids = saved.map((one) => one.id);
		for (const one of used) expect(ids).not.toContain(one.id);
	});

	test('takes the weight of today, and says what cannot be done', async ({ page, server }) => {
		const startedAt = Date.now() - 3 * 24 * 60 * 60_000;
		await seedEntry(server.url, {
			exerciseId: 'floorpress',
			startedAt,
			sets: [0, 1, 2].map(() => ({ reps: 8, weightG: 60_000 })),
			logType: 'weight_reps',
			load: 'barbell',
			finished: true
		});
		await put(
			server,
			randomUUID(),
			favourite(
				'Tot',
				item('floorpress', { weightG: 40_000 }),
				item('squat'),
				item('plank', { targetLow: 15, targetHigh: 40 })
			)
		);
		edit(server, "UPDATE plan_items SET exercise_id = 'gone' WHERE exercise_id = 'plank'");
		await open(page, '/plan/favorite');
		await button(page, /^Folosește azi/).tap();
		await expect(rows(page)).toHaveCount(2);
		await expect(rows(page).nth(0)).toContainText('65 kg');
		await expect(rows(page).nth(1)).toContainText('îți lipsește: Rack.');
	});

	test('renamed and deleted', async ({ page, server }) => {
		for (const name of ['Spate', 'Picioare']) {
			await put(server, randomUUID(), favourite(name, item('fullpushup')));
		}
		await open(page, '/plan/favorite');
		await expect(favourites(page)).toHaveText([/^\s*Picioare/, /^\s*Spate/]);
		await button(favourites(page).nth(1), /^Mai multe/).tap();
		await page.getByRole('menuitem', { name: 'Redenumește' }).tap();
		const name = page.getByRole('textbox', { name: 'Nume' });
		await expect(name).toHaveValue('Spate');
		await name.fill('Brațe');
		await button(page, 'Salvează').tap();
		await expect(favourites(page)).toHaveText([/^\s*Brațe/, /^\s*Picioare/]);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);

		for (const which of ['Brațe', 'Picioare']) {
			await button(favourites(page).first(), /^Mai multe/).tap();
			await page.getByRole('menuitem', { name: 'Șterge' }).tap();
			const asks = page.getByRole('alertdialog', { name: `Ștergi favorita „${which}”?` });
			await button(asks, 'Renunță').tap();
			await expect(favourites(page).first()).toContainText(which);
			await button(favourites(page).first(), /^Mai multe/).tap();
			await page.getByRole('menuitem', { name: 'Șterge' }).tap();
			await button(asks, 'Șterge').tap();
			await expect(favourites(page).filter({ hasText: which })).toHaveCount(0);
		}
		await expect(page.getByText('Nicio favorită încă.')).toBeVisible();
	});
});
