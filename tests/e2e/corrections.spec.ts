import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { addDays, atTime, dayOf, timeOf } from '../../src/lib/domain/day';
import { expect, test } from './fixtures';
import {
	box,
	expectAccessible,
	expectNoSidewaysScroll,
	pick,
	pressMain,
	readLog,
	seedEntry
} from './helpers';

test.setTimeout(60_000);

const MIN = 60_000;
const TZ = 'Europe/Bucharest';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tap = (page: Page, name: string) => button(page, name).tap();
const rows = (page: Page) => page.getByRole('list', { name: 'Seturi' }).getByRole('listitem');
const chosen = (page: Page, name: string) =>
	page.getByRole('listbox', { name, exact: true }).getByRole('option', { selected: true });
const drawer = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const inside = (page: Page, sheet: string, name: string) =>
	drawer(page, sheet).getByRole('button', { name, exact: true });

async function open(page: Page, path: string): Promise<void> {
	await page.goto(path, { waitUntil: 'networkidle' });
}

async function openNew(page: Page, exercise: string, query = ''): Promise<string> {
	const id = randomUUID();
	await open(page, `/log/${id}?exercise=${exercise}${query}`);
	return id;
}

async function openRow(page: Page, index: number): Promise<string> {
	const row = rows(page).filter({ hasText: new RegExp(`^${index + 1}\\.`) });
	await row.getByRole('button').tap();
	const name = `Setul ${index + 1}`;
	await expect(drawer(page, name)).toBeVisible();
	return name;
}

async function fillWhen(page: Page, ms: number): Promise<void> {
	const [year, month, day] = dayOf(ms, TZ).split('-');
	const [hour, minute] = timeOf(ms, TZ).split(':');
	const field = page.getByRole('group', { name: 'Data și ora' });
	for (const [index, text] of [day, month, year, hour, minute].entries()) {
		await field.getByRole('spinbutton').nth(index).focus();
		await page.keyboard.type(text);
	}
}

const stored = (url: string, id: string) => readLog(url, id);
const sets = async (url: string, id: string) => (await stored(url, id))?.sets ?? [];

/** Three stopped sets of 10 with 40 kg, 35 s each, a minute and a half apart. */
async function seedDeadlift(url: string, options: { finished: boolean; ago?: number }) {
	const from = Date.now() - (options.ago ?? 6 * MIN);
	return seedEntry(url, {
		exerciseId: 'deadlift',
		startedAt: from,
		sets: [0, 1, 2].map((n) => {
			const startedAt = from + n * 90_000;
			return { startedAt, stoppedAt: startedAt + 35_000, reps: 10, weightG: 40_000 };
		}),
		finished: options.finished
	});
}

test.describe('without the clock', () => {
	for (const elsewhere of [false, true]) {
		test(`three taps are three sets${elsewhere ? ', while another exercise runs' : ''}`, async ({
			page,
			server
		}) => {
			let running: string | undefined;
			if (elsewhere) {
				const startedAt = Date.now() - 20_000;
				const seeded = await seedEntry(server.url, {
					exerciseId: 'pushup',
					startedAt,
					sets: [{ startedAt }]
				});
				running = seeded.id;
			}
			const id = await openNew(page, 'deadlift');
			const address = page.url();
			await tap(page, 'Scrie fără ceas');
			await expect(page.getByRole('timer')).toHaveCount(0);
			await expect(page.getByRole('listbox', { name: 'Repetări' })).toBeVisible();
			await pick(page, 'Repetări', '10');
			await expectAccessible(page);
			for (const n of [1, 2, 3]) {
				await pressMain(page, 'Salvează setul');
				await expect(page.getByText(`Setul ${n} salvat`)).toBeVisible();
			}
			await expect(rows(page)).toHaveCount(3);
			await expect.poll(async () => (await sets(server.url, id)).length).toBe(3);
			for (const set of await sets(server.url, id)) {
				expect(set).toMatchObject({ reps: 10, startedAt: null, stoppedAt: null });
			}
			await tap(page, 'Anulează');
			await expect(rows(page)).toHaveCount(2);
			await expect.poll(async () => (await sets(server.url, id)).length, { timeout: 3000 }).toBe(2);
			expect(page.url()).toBe(address);
			if (running) {
				expect(await sets(server.url, running)).toMatchObject([{ stoppedAt: null }]);
			}
			await tap(page, 'Cu ceas');
			await expect(page.getByRole('timer', { name: 'Set' })).toBeVisible();
			await expect(button(page, 'Start')).toBeVisible();
		});
	}

	test('a double tap saves one', async ({ page, server }) => {
		const id = await openNew(page, 'pushup');
		await tap(page, 'Scrie fără ceas');
		await page.waitForTimeout(750);
		await button(page, 'Salvează setul').tap();
		await button(page, 'Salvează setul').tap();
		await page.waitForTimeout(1000);
		await expect(rows(page)).toHaveCount(1);
		expect(await sets(server.url, id)).toHaveLength(1);
	});

	test('by type', async ({ page, server }) => {
		const plank = await openNew(page, 'plank');
		await tap(page, 'Scrie fără ceas');
		await expect(chosen(page, 'Minute')).toHaveText('0');
		await expect(chosen(page, 'Secunde')).toHaveText('15');
		await pick(page, 'Secunde', '30');
		await pressMain(page, 'Salvează setul');
		await expect(rows(page)).toHaveText([/30 s/]);
		await expect.poll(() => sets(server.url, plank)).toMatchObject([{ durationMs: 30_000 }]);

		await openNew(page, 'suitcase');
		await tap(page, 'Scrie fără ceas');
		await expect(page.getByRole('listbox')).toHaveCount(3);
		await pressMain(page, 'Salvează setul');
		await expect(rows(page)).toHaveText([/30 s · [\d,]+ kg/]);

		const walk = await openNew(page, 'walk');
		await tap(page, 'Scrie fără ceas');
		await expect(page.getByRole('listbox')).toHaveCount(1);
		await expect(chosen(page, 'Minute')).toHaveText('20');
		await page.getByRole('radio', { name: 'Vioi' }).tap();
		await pressMain(page, 'Salvează setul');
		await expect(rows(page)).toHaveText([/20 min · vioi/]);
		await expect
			.poll(() => sets(server.url, walk))
			.toMatchObject([{ durationMs: 20 * MIN, pace: 'brisk' }]);
	});

	test('"Când" moves the entry, never to the future', async ({ page, server }) => {
		const id = await openNew(page, 'pushup');
		await tap(page, 'Scrie fără ceas');
		await pressMain(page, 'Salvează setul');
		await page.getByRole('button', { name: /^Când: azi, \d\d:\d\d$/ }).tap();
		const today = dayOf(Date.now(), TZ);
		await fillWhen(page, atTime(addDays(today, 1), '18:00', TZ));
		const refusal = page.getByText('Alege un moment din trecut.');
		await expect(refusal).toBeVisible();
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		const wanted = atTime(addDays(today, -1), '18:00', TZ);
		await fillWhen(page, wanted);
		await expect(refusal).toHaveCount(0);
		await expect(button(page, 'Când: ieri, 18:00')).toBeVisible();
		await expect
			.poll(() => stored(server.url, id))
			.toMatchObject({ startedAt: wanted, day: addDays(today, -1) });
	});

	test('a past day', async ({ page, server }) => {
		const day = addDays(dayOf(Date.now(), TZ), -5);
		const id = await openNew(page, 'pushup', `&day=${day}`);
		await expect(button(page, 'Salvează setul')).toBeVisible();
		await expect(button(page, 'Cu ceas')).toHaveCount(0);
		const time = timeOf(Date.now(), TZ);
		await pressMain(page, 'Salvează setul');
		await pressMain(page, 'Salvează setul');
		await expect(rows(page)).toHaveCount(2);
		await expect.poll(async () => (await sets(server.url, id)).length).toBe(2);
		const entry = (await stored(server.url, id))!;
		expect(entry.day).toBe(day);
		expect(Math.abs(entry.startedAt - atTime(day, time, TZ))).toBeLessThan(2 * MIN);
		// What was done days ago isn't going on now.
		const state = (await (await fetch(`${server.url}/api/state`)).json()) as { open: unknown };
		expect(state.open).toBeNull();
	});
});

test.describe('a set from the list', () => {
	test('reps, weight and the weight of all the others', async ({ page, server }) => {
		const { id } = await seedDeadlift(server.url, { finished: false });
		await open(page, `/log/${id}`);
		const sheet = await openRow(page, 1);
		await expectAccessible(page);
		await expectNoSidewaysScroll(page);
		await pick(page, 'Repetări', '8', drawer(page, sheet));
		await pick(page, 'Greutate', '45 kg', drawer(page, sheet));
		await expect
			.poll(async () => (await sets(server.url, id)).map((s) => [s.reps, s.weightG]))
			.toEqual([
				[10, 40_000],
				[8, 45_000],
				[10, 40_000]
			]);
		await inside(page, sheet, 'Schimbă la toate seturile cu 40 kg').tap();
		await inside(page, sheet, 'Gata').tap();
		await expect(rows(page)).toHaveText([/10 .* 45 kg/, /8 .* 45 kg/, /10 .* 45 kg/]);
		await expect
			.poll(async () => (await sets(server.url, id)).map((s) => s.weightG))
			.toEqual([45_000, 45_000, 45_000]);
	});

	test('after "to failure" the time stays above the buttons', async ({ page, server }) => {
		const { id } = await seedDeadlift(server.url, { finished: false });
		await open(page, `/log/${id}`);
		const name = await openRow(page, 1);
		const sheet = drawer(page, name);
		await sheet.getByRole('button', { name: 'to failure' }).tap();
		await expect(sheet.getByRole('button', { name: /^Câte ai reușit/ })).toBeVisible();
		await page.waitForTimeout(400);
		const footer = await box(sheet.locator('footer'));
		const seconds = await box(sheet.getByRole('listbox', { name: 'Secunde' }));
		expect(seconds.y + seconds.height).toBeLessThanOrEqual(footer.y);
		await sheet.getByRole('button', { name: /^Câte ai reușit/ }).tap();
		const inner = drawer(page, 'Câte ai reușit?');
		await pick(page, 'Repetări reușite', '9', inner);
		await expectAccessible(page);
		await inner.getByRole('button', { name: 'Gata' }).tap();
		await expect(inner).toBeHidden();
		await expect(sheet).toBeVisible();
		await expect.poll(async () => (await sets(server.url, id))[1].reps).toBe(9);
	});

	test('a weight that can not be built stays a choice', async ({ page, server }) => {
		const from = Date.now() - 2 * MIN;
		const { id } = await seedEntry(server.url, {
			exerciseId: 'deadlift',
			startedAt: from,
			sets: [{ startedAt: from, stoppedAt: from + 30_000, reps: 5, weightG: 41_300 }]
		});
		await open(page, `/log/${id}`);
		await openRow(page, 0);
		await expect(chosen(page, 'Greutate')).toHaveText('41,3 kg');
	});

	test('the time moves the stop, and the rest with it', async ({ page, server }) => {
		const { id } = await seedDeadlift(server.url, { finished: false });
		await open(page, `/log/${id}`);
		await expect(rows(page).last()).toContainText('0:35 · pauză 0:55');
		const sheet = await openRow(page, 0);
		await pick(page, 'Secunde', '00', drawer(page, sheet));
		await pick(page, 'Minute', '1', drawer(page, sheet));
		await inside(page, sheet, 'Gata').tap();
		await expect(rows(page).last()).toContainText('1:00 · pauză 0:30');
		await expect
			.poll(async () => {
				const [first] = await sets(server.url, id);
				return [first.durationMs, first.stoppedAt! - first.startedAt!];
			})
			.toEqual([MIN, MIN]);
	});

	test('deleting renumbers, and can be undone', async ({ page, server }) => {
		const { id } = await seedDeadlift(server.url, { finished: false });
		await open(page, `/log/${id}`);
		const sheet = await openRow(page, 0);
		await inside(page, sheet, 'Șterge setul').tap();
		await expect(drawer(page, sheet)).toBeHidden();
		await expect(rows(page)).toHaveText([/^2\./, /^1\./]);
		await tap(page, 'Anulează');
		await expect(rows(page)).toHaveCount(3);
		expect(await sets(server.url, id)).toHaveLength(3);
	});
});

test.describe('finishing', () => {
	for (const way of ['Gata', 'Escape', 'outside', 'without the laptop'] as const) {
		test(`asks how it was, and leaves by "${way}"`, async ({ page, server }) => {
			const { id } = await seedDeadlift(server.url, { finished: false });
			await open(page, `/log/${id}`);
			if (way === 'without the laptop') await server.stop();
			await tap(page, 'Gata exercițiul');
			const sheet = drawer(page, 'Cum a fost?');
			await expect(sheet).toBeVisible();
			if (way === 'Gata') {
				await expect
					.poll(async () => (await stored(server.url, id))?.finishedAt ?? null)
					.not.toBeNull();
				await expectAccessible(page);
				await expectNoSidewaysScroll(page);
			}
			await sheet.getByRole('radio', { name: 'Prea greu' }).tap();
			await sheet.getByRole('textbox', { name: 'Notă' }).fill('cu pauze mai lungi');
			if (way === 'Escape') await page.keyboard.press('Escape');
			else if (way === 'outside') await page.touchscreen.tap(20, 60);
			else await inside(page, 'Cum a fost?', 'Gata').tap();
			await expect(page).toHaveURL('/');
			await expect(sheet).toHaveCount(0);
			if (way === 'without the laptop') await server.restart();
			await expect
				.poll(() => stored(server.url, id), { timeout: 15_000 })
				.toMatchObject({
					feel: 'hard',
					note: 'cu pauze mai lungi',
					finishedAt: expect.any(Number)
				});
		});
	}
});

test.describe('a finished entry', () => {
	test('everything can be corrected', async ({ page, server }) => {
		const { id } = await seedDeadlift(server.url, { finished: true, ago: 60 * MIN });
		await open(page, `/log/${id}`);
		await expect(rows(page)).toHaveCount(3);
		await expect(page.getByRole('timer')).toHaveCount(0);
		await expect(button(page, 'Start')).toHaveCount(0);
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);

		await tap(page, 'Adaugă un set');
		await expect(rows(page)).toHaveCount(4);
		await expect(rows(page).last()).toContainText('10 repetări · 40 kg');
		await page.getByRole('radio', { name: 'Ușor' }).tap();
		await page.getByRole('textbox', { name: 'Notă' }).fill('ușor');
		await expect
			.poll(() => stored(server.url, id))
			.toMatchObject({ feel: 'easy', note: 'ușor', finishedAt: expect.any(Number) });
		expect((await sets(server.url, id)).at(-1)).toMatchObject({ startedAt: null });
		await expect(page.getByRole('button', { name: /^Când: / })).toBeVisible();
	});

	test('deleting it goes back at once, and can be undone', async ({ page, server }) => {
		const { id } = await seedDeadlift(server.url, { finished: true });
		await open(page, `/log/${id}`);
		await tap(page, 'Șterge exercițiul');
		await expect(page).toHaveURL('/');
		await tap(page, 'Anulează');
		await page.waitForTimeout(500);
		expect(await sets(server.url, id)).toHaveLength(3);
		await open(page, `/log/${id}`);
		await tap(page, 'Șterge exercițiul');
		await expect(page).toHaveURL('/');
		await expect.poll(() => stored(server.url, id), { timeout: 12_000 }).toBeNull();
	});

	test('of an exercise no longer in the catalog', async ({ page, server }) => {
		const { id } = await seedDeadlift(server.url, { finished: true });
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
		db.prepare('UPDATE entries SET exercise_id = ? WHERE id = ?').run('gone', id);
		db.close();
		await open(page, `/log/${id}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'Barbell deadlift from blocks'
		);
		await expect(page.getByRole('heading', { level: 1 }).getByRole('button')).toHaveCount(0);
		const sheet = await openRow(page, 2);
		await pick(page, 'Repetări', '12', drawer(page, sheet));
		await expect
			.poll(async () => (await sets(server.url, id)).map((s) => s.reps))
			.toEqual([10, 10, 12]);
	});
});

test.describe('left running', () => {
	async function openRunning(page: Page, url: string, exerciseId: string, minutes: number) {
		const startedAt = Date.now() - minutes * MIN;
		const { id } = await seedEntry(url, { exerciseId, startedAt, sets: [{ startedAt }] });
		await open(page, `/log/${id}`);
		return { id, startedAt };
	}
	const question = (page: Page) => page.getByText('Setul a rămas pornit. Cât a durat?');

	test('asks how long it took', async ({ page, server }) => {
		const { id, startedAt } = await openRunning(page, server.url, 'plank', 31);
		await expect(question(page)).toBeVisible();
		await expect(page.getByRole('timer')).toHaveCount(0);
		await expect(chosen(page, 'Secunde')).toHaveText('15');
		await expectAccessible(page);
		await pick(page, 'Secunde', '45');
		await pressMain(page, 'Salvează');
		await expect(question(page)).toHaveCount(0);
		await expect
			.poll(() => sets(server.url, id))
			.toMatchObject([{ durationMs: 45_000, stoppedAt: startedAt + 45_000 }]);
	});

	test('"Nu știu" leaves the time out', async ({ page, server }) => {
		const { id, startedAt } = await openRunning(page, server.url, 'pushup', 31);
		await tap(page, 'Nu știu');
		await expect
			.poll(() => sets(server.url, id))
			.toMatchObject([{ durationMs: null, stoppedAt: startedAt, reps: 5 }]);
	});

	test('"Șterge setul" removes it', async ({ page, server }) => {
		const { id } = await openRunning(page, server.url, 'pushup', 31);
		await tap(page, 'Șterge setul');
		await expect(question(page)).toHaveCount(0);
		await expect(button(page, 'Start')).toBeVisible();
		await expect.poll(async () => (await sets(server.url, id)).length, { timeout: 12_000 }).toBe(0);
	});

	test('a walk may take 4 hours', async ({ page, server }) => {
		await openRunning(page, server.url, 'walk', 241);
		await expect(question(page)).toBeVisible();
		await expect(page.getByRole('listbox')).toHaveCount(1);
		await openRunning(page, server.url, 'walk', 31);
		await expect(button(page, 'Stop')).toBeVisible();
		await expect(question(page)).toHaveCount(0);
	});
});
