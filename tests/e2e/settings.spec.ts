import AxeBuilder from '@axe-core/playwright';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const GEAR = '/setari/echipament';
const PLATES = '/setari/discuri';

/** Waits for the page to be interactive: before that, presses are lost. */
async function open(page: Page, path: string): Promise<void> {
	await page.goto(path, { waitUntil: 'networkidle' });
}

function rows(dataDir: string, sql: string): unknown[] {
	const db = new DatabaseSync(join(dataDir, 'homegym.db'));
	try {
		return db.prepare(sql).all();
	} finally {
		db.close();
	}
}

const line = (page: Page, name: string) =>
	page
		.getByRole('main')
		.getByRole('listitem')
		.filter({ hasText: `${name}: ` });
const count = (page: Page, kg: string) =>
	page.getByRole('textbox', { name: `Discuri de ${kg} kg`, exact: true });
const bar = (page: Page, name: string) => page.getByRole('group', { name });
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Adaugă disc' });
const errorToast = (page: Page) => page.getByRole('region', { name: 'Notificări' });

async function openDrawer(page: Page) {
	await page.getByRole('button', { name: 'Adaugă disc' }).click();
	await expect(drawer(page)).toBeVisible();
	return drawer(page);
}

test.describe('endpoints', () => {
	test.skip(({ viewport }) => viewport!.width >= 768, 'nothing here depends on the screen');

	type Method = 'PATCH' | 'PUT' | 'DELETE';
	type Case = [Method, string, unknown, number, unknown?];

	const PLATE = { weightG: 1250, count: 2 };
	const CASES: Case[] = [
		['PATCH', 'equipment/rack', { owned: true }, 200, { owned: true, use: 'use' }],
		['PATCH', 'equipment/rack', { use: 'rare' }, 200, { owned: true, use: 'rare' }],
		['PATCH', 'equipment/sauna', { owned: true }, 404],
		['PATCH', 'bars/smith', { weightG: 10000 }, 404],
		['PATCH', 'equipment/rack', { use: 'mult' }, 400],
		['PATCH', 'equipment/rack', {}, 400],
		['PATCH', 'equipment/rack', '{ "owned": ', 400],
		['PATCH', 'bars/dumbbell', { weightG: 2300 }, 200, { weightG: 2300, maxPerEndG: null }],
		['PATCH', 'bars/dumbbell', { weightG: null }, 200, { weightG: null, maxPerEndG: null }],
		['PATCH', 'bars/olympic', { weightG: 0 }, 400],
		['PATCH', 'bars/olympic', { weightG: 50010 }, 400],
		['PATCH', 'bars/olympic', { weightG: 15005 }, 400],
		['PATCH', 'bars/olympic', { maxPerEndG: 0 }, 400],
		['PATCH', 'bars/olympic', {}, 400],
		['PUT', 'plates/1250', { count: 2 }, 200, PLATE],
		['PUT', 'plates/1250', { count: 2 }, 200, PLATE],
		['PUT', 'plates/90', { count: 2 }, 400],
		['PUT', 'plates/50010', { count: 2 }, 400],
		['PUT', 'plates/1255', { count: 2 }, 400],
		['PUT', 'plates/abc', { count: 2 }, 400],
		['PUT', 'plates/1250', { count: -1 }, 400],
		['PUT', 'plates/1250', { count: 21 }, 400],
		['PUT', 'plates/1250', { count: 1.5 }, 400],
		['DELETE', 'plates/1250', undefined, 200, { weightG: 1250, removed: true }],
		['DELETE', 'plates/1250', undefined, 200, { weightG: 1250, removed: true }]
	];

	test('answer with the stored record or a sentence', async ({ request, server }) => {
		const call = (method: Method, path: string, data?: unknown) =>
			request.fetch(`/api/${path}`, {
				method,
				headers: { 'content-type': 'application/json', origin: server.url },
				...(data === undefined ? {} : { data: typeof data === 'string' ? Buffer.from(data) : data })
			});
		for (const [method, path, data, status, answer] of CASES) {
			const name = `${method} ${path} ${JSON.stringify(data)}`;
			const response = await call(method, path, data);
			expect(response.status(), name).toBe(status);
			expect(await response.json(), name).toEqual(answer ?? { error: expect.any(String) });
			if (path === 'plates/1250' && method === 'PUT') {
				expect(rows(server.dataDir, 'SELECT * FROM plates WHERE weight_g = 1250')).toHaveLength(1);
			}
		}

		for (const grams of [500, 1000, 1250, 2000, 25000]) {
			expect((await call('PUT', `plates/${grams}`, { count: 2 })).status()).toBe(200);
		}
		const eleventh = await call('PUT', 'plates/750', { count: 2 });
		expect(eleventh.status()).toBe(400);
		expect(await eleventh.json()).toEqual({ error: 'Poți avea cel mult 10 feluri de discuri.' });
		expect((await call('PUT', 'plates/500', { count: 4 })).status()).toBe(200);
	});

	test('a write tells the open pages', async ({ request, server }) => {
		const events = await fetch(`${server.url}/api/events`);
		const reader = (events.body as ReadableStream<Uint8Array>).getReader();
		const decoder = new TextDecoder();
		let text = decoder.decode((await reader.read()).value);
		const writes = [
			['patch', 'equipment/rack', { owned: true }],
			['patch', 'bars/z', { weightG: 7000 }],
			['put', 'plates/1250', { count: 2 }],
			['delete', 'plates/1250', undefined]
		] as const;
		for (const [method, path, data] of writes) {
			text = '';
			await request[method](`/api/${path}`, {
				headers: { 'content-type': 'application/json', origin: server.url },
				...(data ? { data } : {})
			});
			while (!text.includes('event: changed')) {
				text += decoder.decode((await reader.read()).value);
			}
		}
		await reader.cancel();
		expect(text).toContain('event: changed');
	});
});

test('the tab leads to the settings pages', async ({ page }) => {
	await open(page, '/');
	await page.getByRole('navigation').getByRole('link', { name: 'Setări' }).click();
	await expect(page).toHaveURL('/setari');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Setări');
	const links = page.getByRole('main').getByRole('link');
	const names = ['Echipament', 'Discuri și bare', 'Reguli', 'Claude', 'Date și copii'];
	await expect(links).toHaveText(names);
	await links.first().click();
	await expect(page).toHaveURL(GEAR);
	await page.getByRole('link', { name: 'Înapoi' }).click();
	await links.nth(1).click();
	await expect(page).toHaveURL(PLATES);
});

test('equipment: owned, then how often', async ({ page }) => {
	await open(page, GEAR);
	const rack = page.getByRole('switch', { name: 'Rack' });
	const use = page.getByRole('radiogroup', { name: 'Rack, cât de des' });
	await expect(rack).not.toBeChecked();
	await expect(use).toHaveCount(0);

	await rack.click();
	await expect(use.getByRole('radio')).toHaveText(['Folosesc', 'Rar', 'Deloc']);
	await expect(use.getByRole('radio', { name: 'Folosesc' })).toBeChecked();
	const saved = page.waitForResponse((r) => r.request().postData() === '{"use":"rare"}');
	await use.getByRole('radio', { name: 'Rar' }).click();
	await saved;
	await page.reload({ waitUntil: 'networkidle' });
	await expect(rack).toBeChecked();
	await expect(use.getByRole('radio', { name: 'Rar' })).toBeChecked();
});

test('what each bar can weigh, only for what is owned', async ({ page, request, server }) => {
	await open(page, PLATES);
	const all = [
		'Bara olimpică: 15–155 kg, din 5 în 5',
		'Bara Z: 7,5–147,5 kg, din 5 în 5',
		'Landmine: 0–140 kg discuri, din 2,5 în 2,5',
		'Două gantere: 0–35 kg fiecare, din 5 în 5, fără bară',
		'O ganteră: 0–140 kg, din 5 în 5, fără bară',
		'Un disc ținut în mâini: 2,5–20 kg, 5 greutăți',
		'Cureaua pentru cap și gât: 2,5–140 kg, din 2,5 în 2,5',
		'Rola pentru încheietură: 2,5–17,5 kg, din 2,5 în 2,5'
	];
	const lines = page.getByRole('list', { name: 'Ce greutăți poți face' }).getByRole('listitem');
	await expect(lines).toHaveText(all);
	await expect(bar(page, 'Bara Z')).toBeVisible();

	const own = (id: string, owned: boolean) =>
		request.patch(`/api/equipment/${id}`, { headers: { origin: server.url }, data: { owned } });
	await own('zbar', false);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(lines).toHaveText(all.filter((text) => !text.startsWith('Bara Z')));
	await expect(bar(page, 'Bara Z')).toHaveCount(0);

	// The landmine alone can't be used without the bar.
	await own('bar', false);
	await own('dumbbells', false);
	for (const id of ['plate', 'neckstrap', 'wristroller']) await own(id, false);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(page.getByText('Alege întâi echipamentul')).toBeVisible();
	await page.getByRole('main').getByRole('link', { name: 'Echipament' }).click();
	await expect(page).toHaveURL(GEAR);
});

test('a usual plate is added with one tap', async ({ page }) => {
	await open(page, PLATES);
	const sheet = await openDrawer(page);
	await expect(sheet.getByRole('button', { name: '20 kg', exact: true })).toHaveCount(0);
	await sheet.getByRole('button', { name: '1,25 kg', exact: true }).click();
	await expect(sheet).toBeHidden();
	await expect(count(page, '1,25')).toHaveValue('2');
	await expect(line(page, 'Bara olimpică')).toHaveText(
		'Bara olimpică: 15–157,5 kg, din 2,5 în 2,5'
	);
});

test('any other plate is typed, and checked', async ({ page, server }) => {
	await open(page, PLATES);
	const sheet = await openDrawer(page);
	const field = sheet.getByRole('textbox', { name: 'Altă greutate' });
	const add = sheet.getByRole('button', { name: 'Adaugă', exact: true });
	const refused = [
		['60', 'Scrie o greutate între 0,1 și 50 kg.'],
		['0', 'Scrie o greutate între 0,1 și 50 kg.'],
		['abc', 'Scrie un număr cu cel mult două zecimale.'],
		['1,255', 'Scrie un număr cu cel mult două zecimale.'],
		['', 'Scrie un număr cu cel mult două zecimale.'],
		['5', 'Ai deja discuri de 5 kg.']
	];
	for (const [text, message] of refused) {
		await field.fill(text);
		await add.click();
		await expect(sheet.getByText(message)).toBeVisible();
		await expect(field).toHaveAccessibleDescription(message);
		await expect(field).toHaveValue(text);
	}
	expect(rows(server.dataDir, 'SELECT * FROM plates')).toHaveLength(5);

	await field.fill('3,37');
	await add.click();
	await expect(sheet).toBeHidden();
	await expect(count(page, '3,37')).toHaveValue('2');

	await openDrawer(page);
	await expect(field).toHaveValue('');
	await field.fill('2.25 kg');
	await field.press('Enter');
	await expect(sheet).toBeHidden();
	await expect(count(page, '2,25')).toHaveValue('2');
	await expect
		.poll(() => rows(server.dataDir, 'SELECT weight_g FROM plates ORDER BY weight_g').slice(0, 3))
		.toEqual([{ weight_g: 2250 }, { weight_g: 2500 }, { weight_g: 3370 }]);
});

test('closing the drawer adds nothing', async ({ page, server }) => {
	await open(page, PLATES);
	const sheet = await openDrawer(page);
	await sheet.getByRole('textbox', { name: 'Altă greutate' }).fill('3,37');
	await sheet.getByRole('button', { name: 'Închide' }).click();
	await expect(sheet).toBeHidden();
	await page.waitForLoadState('networkidle');
	await expect(count(page, '3,37')).toHaveCount(0);
	expect(rows(server.dataDir, 'SELECT * FROM plates')).toHaveLength(5);
});

test('a removed plate can be brought back with its count', async ({ page }) => {
	await open(page, PLATES);
	await page.getByRole('button', { name: 'Scoate discurile de 20 kg' }).click();
	await expect(count(page, '20')).toHaveCount(0);
	await expect(line(page, 'Bara olimpică')).toHaveText('Bara olimpică: 15–115 kg, din 5 în 5');
	await expect(page.getByText('Am scos discurile de 20 kg.')).toBeVisible();
	await page.getByRole('button', { name: 'Anulează' }).click();
	await expect(count(page, '20')).toHaveValue('2');
	await expect(line(page, 'Bara olimpică')).toHaveText('Bara olimpică: 15–155 kg, din 5 în 5');
	await page.waitForLoadState('networkidle');
	await page.reload({ waitUntil: 'networkidle' });
	await expect(count(page, '20')).toHaveValue('2');
});

test('the last of several quick taps wins, over a slow connection', async ({ page, server }) => {
	await open(page, PLATES);
	await page.route('**/api/plates/**', async (route) => {
		await new Promise((done) => setTimeout(done, 300));
		await route.continue();
	});
	const more = page
		.getByRole('listitem')
		.filter({ has: count(page, '10') })
		.getByRole('button', { name: 'Crește' });
	for (const expected of ['5', '6', '7']) {
		await more.click();
		await expect(count(page, '10')).toHaveValue(expected);
	}
	await expect
		.poll(() => rows(server.dataDir, 'SELECT count FROM plates WHERE weight_g = 10000'))
		.toEqual([{ count: 7 }]);
	await page.waitForLoadState('networkidle');
	await expect(count(page, '10')).toHaveValue('7');
	await page.reload({ waitUntil: 'networkidle' });
	await expect(count(page, '10')).toHaveValue('7');
});

test('a failed save puts the stored value back and says so', async ({ page }) => {
	await open(page, PLATES);
	await page.route('**/api/plates/**', (route) =>
		route.fulfill({ status: 500, json: { error: 'Nu s-a putut salva.' } })
	);
	await page
		.getByRole('listitem')
		.filter({ has: count(page, '10') })
		.getByRole('button', { name: 'Crește' })
		.click();
	await expect(errorToast(page)).toContainText('Nu s-a putut salva.');
	await expect(count(page, '10')).toHaveValue('4');

	// The laptop doesn't answer at all: the page stays usable.
	await page.unroute('**/api/plates/**');
	await page.route('**/*', (route) => route.abort());
	await page.getByRole('button', { name: 'Scoate discurile de 5 kg' }).click();
	await expect(errorToast(page)).toContainText('Aplicația nu răspunde. Modificarea nu s-a salvat.');
	await expect(count(page, '5')).toHaveValue('4');
});

test('a cleared count comes back without a request', async ({ page }) => {
	await open(page, PLATES);
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));
	await count(page, '10').fill('');
	await count(page, '10').press('Tab');
	await expect(count(page, '10')).toHaveValue('4');
	await page.waitForLoadState('networkidle');
	expect(requests.filter((url) => url.includes('/api/'))).toEqual([]);
	await expect(errorToast(page).getByRole('listitem')).toHaveCount(0);
});

test('a typed count that is not whole or too large is refused and says why', async ({
	page,
	server
}) => {
	await open(page, PLATES);
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));
	const field = count(page, '10');
	const row = page.getByRole('listitem').filter({ has: field });
	const message = 'Scrie un număr întreg între 0 și 20.';
	for (const [text, key] of [
		['50', 'Enter'],
		['2,5', 'Tab'],
		['21', 'Tab'],
		['1.5', 'Enter']
	]) {
		await field.click();
		await field.press('ControlOrMeta+a');
		await field.pressSequentially(text);
		await field.press(key);
		await expect(row.getByRole('alert'), text).toHaveText(message);
		await expect(field, text).toHaveAccessibleDescription(message);
		await expect(field, text).toHaveValue('4');
		await field.blur();
		await expect(row.getByRole('alert'), text).toHaveText(message);
		await field.fill('4');
		await field.press('Enter');
		await expect(row.getByRole('alert'), text).toHaveCount(0);
	}
	expect(requests.filter((url) => url.includes('/api/plates'))).toEqual([]);

	// Refused, then stepped: from the count that was there, and the message goes.
	await field.fill('50');
	await row.getByRole('button', { name: 'Crește' }).click();
	await expect(field).toHaveValue('5');
	await expect(row.getByRole('alert')).toHaveCount(0);
	await field.fill('20');
	await field.press('Tab');
	const stored = () => rows(server.dataDir, 'SELECT count FROM plates WHERE weight_g = 10000');
	await expect.poll(stored).toEqual([{ count: 20 }]);
	// The largest count, where the refused number would end up by itself.
	await field.fill('99');
	await field.press('Tab');
	await expect(row.getByRole('alert')).toHaveText(message);
	await expect(field).toHaveValue('20');
	expect(stored()).toEqual([{ count: 20 }]);
});

test('the undo of a removed size goes away when ten others are there', async ({
	page,
	request,
	server
}) => {
	for (const grams of [500, 1000, 1250, 2000, 25_000]) {
		await request.put(`/api/plates/${grams}`, {
			headers: { origin: server.url },
			data: { count: 2 }
		});
	}
	await open(page, PLATES);
	const undo = page.getByRole('button', { name: 'Anulează' });
	await page.getByRole('button', { name: 'Scoate discurile de 20 kg' }).click();
	await expect(undo).toBeVisible();
	const sheet = await openDrawer(page);
	await sheet.getByRole('textbox', { name: 'Altă greutate' }).fill('0,75');
	await sheet.getByRole('textbox', { name: 'Altă greutate' }).press('Enter');
	await expect(count(page, '0,75')).toHaveValue('2');
	await expect(undo).toHaveCount(0);
	await expect(errorToast(page).getByRole('listitem')).toHaveCount(0);
});

test('bars: weight and the most one end can hold', async ({ page, server }) => {
	await open(page, PLATES);
	const weight = bar(page, 'Bara ganterei').getByRole('textbox', { name: 'Greutate' });
	await expect(weight).toHaveValue('');
	await expect(weight).toHaveAttribute('placeholder', 'Necântărită');

	await weight.fill('2,3');
	await weight.press('Tab');
	await expect(line(page, 'Două gantere')).toHaveText(
		'Două gantere: 2,3–37,3 kg fiecare, din 5 în 5'
	);
	await expect(line(page, 'O ganteră')).toHaveText('O ganteră: 2,3–142,3 kg, din 5 în 5');
	await weight.fill('x');
	await weight.press('Tab');
	await expect(weight).toHaveAccessibleDescription('Scrie un număr cu cel mult două zecimale.');
	await expect(weight).toHaveValue('x');
	await page.waitForLoadState('networkidle');
	expect(rows(server.dataDir, "SELECT weight_g FROM bars WHERE id = 'dumbbell'")).toEqual([
		{ weight_g: 2300 }
	]);
	await weight.fill('');
	await weight.press('Enter');
	await expect(weight).not.toHaveAttribute('aria-invalid', 'true');
	await expect(line(page, 'Două gantere')).toContainText('fără bară');

	const most = bar(page, 'Bara olimpică').getByRole('textbox', {
		name: 'Maximum pe fiecare capăt'
	});
	await most.fill('20');
	await most.press('Enter');
	await expect(line(page, 'Bara olimpică')).toHaveText('Bara olimpică: 15–55 kg, din 5 în 5');
	await expect(line(page, 'Bara Z')).toContainText('7,5–147,5 kg');
	await page.waitForLoadState('networkidle');
	await page.reload({ waitUntil: 'networkidle' });
	await expect(most).toHaveValue('20');
	await expect(weight).toHaveValue('');
});

test('without plates only the bar is left', async ({ page }) => {
	await open(page, PLATES);
	const remove = page.getByRole('button', { name: /^Scoate discurile/ });
	for (let left = 5; left > 0; left--) {
		await expect(remove).toHaveCount(left);
		await remove.first().click();
	}
	await expect(remove).toHaveCount(0);
	await expect(line(page, 'Bara olimpică')).toHaveText('Bara olimpică: doar 15 kg');
	await page.waitForLoadState('networkidle');
	await page.reload({ waitUntil: 'networkidle' });
	await expect(line(page, 'Bara olimpică')).toHaveText('Bara olimpică: doar 15 kg');
	await expect(page.getByRole('button', { name: 'Adaugă disc' })).toBeEnabled();
});

test('the settings pass axe and fit a width of 360 px', async ({ page }) => {
	const check = async () => {
		await page.waitForFunction(() =>
			document
				.getAnimations()
				.every((a) => a.playState !== 'running' || a.timeline !== document.timeline)
		);
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	};
	for (const path of ['/setari', GEAR, PLATES]) {
		await open(page, path);
		await check();
	}
	await openDrawer(page);
	await check();
	await page.setViewportSize({ width: 360, height: 640 });
	for (const path of ['/setari', GEAR, PLATES]) {
		await open(page, path);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
			path
		).toBeLessThanOrEqual(360);
	}
});
