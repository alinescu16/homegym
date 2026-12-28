import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Locator, Page } from '@playwright/test';
import { addDays, atTime, dayOf, weekOf } from '../../src/lib/domain/day';
import { LIMITED_MUSCLES, MUSCLE_LABELS } from '../../src/lib/domain/exercise';
import { formatDate } from '../../src/lib/domain/format';
import { seedYears } from '../../src/lib/server/db/seed-years';
import { expect, test } from './fixtures';
import {
	box,
	eveningTz,
	expectAccessible,
	expectNoSidewaysScroll,
	patch,
	pressMain,
	seedEntry,
	send,
	showMonth,
	swipe,
	type Server
} from './helpers';

const TZ = eveningTz();
test.setTimeout(60_000);
test.use({ serverEnv: { APP_TZ: TZ } });

const MIN = 60_000;
const today = () => dayOf(Date.now(), TZ);
const monthOf = (day: string) => day.slice(0, 7);
const lastMonth = () => monthOf(addDays(`${monthOf(today())}-01`, -1));
const nameOf = (day: string) => formatDate(day).split(', ')[1];
/** Of the heading that the calendar has for a screen reader. */
const monthName = (month: string) =>
	new Intl.DateTimeFormat('ro', { timeZone: 'UTC', month: 'long', year: 'numeric' })
		.format(new Date(`${month}-01T00:00:00Z`))
		.replace(/^./, (letter) => 'Calendar ' + letter.toUpperCase());

const open = (page: Page, path = '/progres') => page.goto(path, { waitUntil: 'networkidle' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const grid = (page: Page) => page.getByRole('grid');
const cell = (page: Page, day: string) => grid(page).locator(`button[data-value="${day}"]`);
const shade = cell;

/** `count` sets from 11:00, over `minutes`. */
function seedDay(url: string, day: string, count: number, minutes: number) {
	const start = atTime(day, '11:00', TZ);
	const step = count === 1 ? 0 : (minutes * MIN - 30_000) / (count - 1);
	return seedEntry(url, {
		exerciseId: 'pushup',
		startedAt: start,
		finished: true,
		sets: Array.from({ length: count }, (_, n) => ({
			startedAt: start + n * step,
			stoppedAt: start + n * step + 30_000,
			reps: 10
		}))
	});
}

test('the tab stands between Exerciții and Setări', async ({ page }) => {
	await open(page, '/');
	const tabs = page.getByRole('navigation', { name: 'Principal' }).getByRole('link');
	await expect(tabs).toHaveText(['Azi', 'Exerciții', 'Progres', 'Setări']);
	await tabs.nth(2).tap();
	await expect(page).toHaveURL('/progres');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Progres');
	await expect(tabs.nth(2)).toHaveAttribute('aria-current', 'page');
});

test('active and full days', async ({ page, server }) => {
	const month = lastMonth();
	const [full, active, empty] = [`${month}-25`, `${month}-22`, `${month}-14`];
	await seedDay(server.url, full, 9, 41);
	await seedDay(server.url, active, 3, 6);
	await open(page, `/progres?luna=${month}`);
	await showMonth(page);
	await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText(monthName(month));
	await expect(cell(page, full)).toHaveAccessibleName(`${nameOf(full)}, 9 seturi, 41 min`);
	await expect(cell(page, active)).toHaveAccessibleName(`${nameOf(active)}, 3 seturi, 6 min`);
	await expect(cell(page, empty)).toHaveAccessibleName(nameOf(empty));
	const colour = (day: string) =>
		shade(page, day).evaluate((element) => getComputedStyle(element).backgroundColor);
	expect(new Set([await colour(full), await colour(active), await colour(empty)]).size).toBe(3);
	await expect(shade(page, full)).toHaveAttribute('data-kind', 'full');
	await expect(shade(page, active)).toHaveAttribute('data-kind', 'active');
	await expect(grid(page).locator('[data-dot]')).toHaveCount(1);
	await expect(cell(page, full).locator('[data-dot]')).toHaveCount(1);
	await expectAccessible(page);

	await page.setViewportSize({ width: 360, height: 640 });
	await expectNoSidewaysScroll(page);
	// A week is a row of its own.
	const rows = [1, 7, 8].map((n) => addDays(weekOf(empty)[0], n - 1));
	const [monday, sunday, next] = await Promise.all(rows.map((day) => box(cell(page, day))));
	expect(sunday.y).toBe(monday.y);
	expect(sunday.x).toBeGreaterThan(monday.x + 6 * 44 - 1);
	expect(next.x).toBe(monday.x);
	expect(next.y).toBeGreaterThanOrEqual(monday.y + monday.height);
	const targets = [button(page, 'Luna trecută'), button(page, 'Luna viitoare')];
	for (const target of [...targets, ...(await grid(page).locator('button').all())]) {
		const { width, height } = await box(target);
		expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
	}
});

test('the months', async ({ page, server }) => {
	const [present, before] = [monthOf(today()), lastMonth()];
	await seedDay(server.url, `${before}-12`, 3, 6);
	const title = page.getByRole('heading', { level: 2 }).first();
	await open(page);
	await showMonth(page);
	await expect(title).toHaveText(monthName(present));
	await expect(grid(page).getByRole('columnheader').first()).toHaveAccessibleName('luni');
	// A Monday stands under it.
	const first = await box(grid(page).getByRole('columnheader').first());
	const monday = Array.from({ length: 7 }, (_, n) => `${before}-0${n + 1}`).find(
		(day) => new Date(`${day}T00:00:00Z`).getUTCDay() === 1
	)!;
	await expect(button(page, 'Luna viitoare')).toBeDisabled();
	await button(page, 'Luna trecută').tap();
	await expect(title).toHaveText(monthName(before));
	await expect(page).toHaveURL(`/progres?luna=${before}`);
	// Nothing was logged before it.
	await expect(button(page, 'Luna trecută')).toBeDisabled();
	expect(Math.abs((await box(cell(page, monday))).x - first.x)).toBeLessThan(2);
	await page.reload({ waitUntil: 'networkidle' });
	await showMonth(page);
	await expect(title).toHaveText(monthName(before));
	await button(page, 'Luna viitoare').tap();
	await expect(title).toHaveText(monthName(present));
	await expect(button(page, 'Luna viitoare')).toBeDisabled();
	await expect(button(page, 'Luna asta')).toHaveCount(0);
	await button(page, 'Luna trecută').tap();
	await button(page, 'Luna asta').tap();
	await expect(title).toHaveText(monthName(present));
	await expect(page).toHaveURL('/progres');
	for (const wrong of ['2026-13', 'abc', '2999-01']) {
		await open(page, `/progres?luna=${wrong}`);
		await showMonth(page);
		await expect(title).toHaveText(monthName(present));
	}
});

test('a day is chosen in place, by finger and by keyboard', async ({ page, server }) => {
	const month = lastMonth();
	await seedDay(server.url, addDays(`${month}-01`, -20), 3, 6);
	await open(page, `/progres?luna=${month}`);
	await showMonth(page);
	await cell(page, `${month}-12`).tap();
	await expect(page).toHaveURL(`/progres?zi=${month}-12&luna=${month}`);
	await expect(cell(page, `${month}-12`).locator('xpath=..')).toHaveAttribute(
		'aria-selected',
		'true'
	);

	await cell(page, `${month}-12`).focus();
	await page.keyboard.press('ArrowRight');
	await expect(cell(page, `${month}-13`)).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(cell(page, `${month}-20`)).toBeFocused();
	// Over the edge of the month the focus goes along.
	for (const n of [1, 2]) {
		await page.keyboard.press('ArrowUp');
		await expect(cell(page, `${month}-${20 - n * 7}`.replace(/-(\d)$/, '-0$1'))).toBeFocused();
	}
	await page.keyboard.press('ArrowUp');
	const earlier = addDays(`${month}-06`, -7);
	await expect(cell(page, earlier)).toBeFocused();
	await expect(page).toHaveURL(`/progres?zi=${month}-12&luna=${monthOf(earlier)}`);
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(`/progres?zi=${earlier}&luna=${monthOf(earlier)}`);
	await expect(page.locator('time').first()).toHaveAttribute('datetime', earlier);

	await open(page);
	await showMonth(page);
	const tomorrow = addDays(today(), 1);
	if (monthOf(tomorrow) === monthOf(today())) await expect(cell(page, tomorrow)).toBeDisabled();
	await expect(grid(page).locator('[aria-current="date"]')).toHaveAttribute('data-value', today());
});

test('the body follows the chosen day, always the same one', async ({ page, server }) => {
	test.slow();
	const [legs, chest, rest] = [1, 2, 3].map((ago) => addDays(today(), -ago));
	await lift(server, 'squat', legs, times(7, { reps: 8 }));
	await lift(server, 'pushup', chest, times(4, { reps: 8 }));
	await page.addInitScript(() => {
		const seen = new Set<unknown>();
		// eslint-disable-next-line @typescript-eslint/unbound-method
		const own = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function (
			this: HTMLCanvasElement,
			...given: [string, object?]
		) {
			const context = own.apply(this, given) as unknown;
			if (given[0].startsWith('webgl') && context) seen.add(context);
			Object.assign(window, { contexts: seen.size });
			return context as never;
		} as typeof own;
	});
	const models: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('body')) models.push(request.url());
	});
	await open(page, `/progres?zi=${legs}`);
	const body = section(page, 'Mușchi lucrați');
	const names = body.locator('[data-body] p');
	const slider = page.getByRole('slider', { name: 'Rotește corpul' });
	await expect(names.filter({ hasText: 'Coapse' }).first()).toBeVisible({ timeout: 20_000 });
	await expect(names.filter({ hasText: 'Piept' })).toHaveCount(0);
	const loaded = models.length;
	const angle = await slider.getAttribute('aria-valuenow');

	await showMonth(page);
	const choose = async (day: string) => {
		if (!(await cell(page, day).isVisible())) await button(page, 'Luna trecută').tap();
		await cell(page, day).tap();
		await expect(page).toHaveURL(new RegExp(`zi=${day}`));
	};
	await choose(chest);
	await expect(names.filter({ hasText: 'Piept' })).toBeVisible();
	await expect(names.filter({ hasText: 'Coapse' })).toHaveCount(0);
	expect(await slider.getAttribute('aria-valuenow')).toBe(angle);
	await choose(rest);
	await expect(body.getByText('Nimic lucrat în această zi.')).toBeVisible();
	await expect(names).toHaveCount(0);
	await expect(body.locator('canvas')).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { contexts: number }).contexts)).toBe(1);
	expect(models).toHaveLength(loaded);

	await choose(chest);
	await body.getByRole('link', { name: 'Vezi exercițiile: 4 seturi' }).tap();
	await expect(page).toHaveURL(`/?zi=${chest}`);
	await expect(page.getByRole('list', { name: 'Exerciții făcute' })).toBeVisible();
});

test('follows what happens on another page', async ({ page, browser, server }) => {
	const day = today();
	await open(page);
	await showMonth(page);
	await expect(shade(page, day)).toHaveAttribute('data-kind', 'empty');
	const other = await browser.newContext({ baseURL: server.url, hasTouch: true });
	const second = await other.newPage();
	await open(second, '/log/11111111-1111-4111-8111-111111111111?exercise=pushup');
	await pressMain(second, 'Start');
	await expect(shade(page, day)).toHaveAttribute('data-kind', 'active', { timeout: 3000 });
	await button(second, 'Renunță la set').tap();
	// The delete waits for its undo.
	await expect(shade(page, day)).toHaveAttribute('data-kind', 'empty', { timeout: 12_000 });
	await other.close();
});

test('the only entry of a day, deleted', async ({ page, server }) => {
	const day = `${lastMonth()}-10`;
	const { id } = await seedDay(server.url, day, 3, 6);
	await open(page, `/progres?luna=${monthOf(day)}`);
	await showMonth(page);
	await expect(shade(page, day)).toHaveAttribute('data-kind', 'active');
	const second = await page.context().newPage();
	await open(second, `/log/${id}`);
	await button(second, 'Șterge exercițiul').tap();
	await expect(shade(page, day)).toHaveAttribute('data-kind', 'empty', { timeout: 12_000 });
});

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const headings = (page: Page) => page.getByRole('heading', { level: 2 });

/** One finished entry at 11:00 of a day, or `after` some minutes; the sets are 2 minutes apart. */
function lift(
	server: Server,
	exerciseId: string,
	day: string,
	sets: { reps?: number; weightG?: number; toFailure?: boolean; durationMs?: number }[],
	{ after = 0, clock = true } = {}
) {
	const start = atTime(day, '11:00', TZ) + after * MIN;
	const at = (n: number) => ({
		startedAt: start + n * 2 * MIN,
		stoppedAt: start + n * 2 * MIN + (sets[n].durationMs ?? 30_000)
	});
	return seedEntry(server.url, {
		exerciseId,
		startedAt: start,
		finished: true,
		sets: sets.map((set, n) => ({ ...set, ...(clock ? at(n) : {}) }))
	});
}
const times = <T>(count: number, one: T): T[] => Array.from({ length: count }, () => one);

test.describe('the figures', () => {
	test('nothing logged: the calendar, and "+" for the day chosen', async ({ page }) => {
		await open(page);
		await expect(page.getByText('Aici apar cifrele după primele seturi.')).toBeVisible();
		const plus = page.getByRole('main').getByRole('link', { name: /^Adaugă un exercițiu făcut, / });
		await expect(plus).toHaveCount(1);
		await expect(plus).toHaveAttribute('href', '/adauga');
		await expect(plus).toHaveAttribute('data-shell', 'add');
		const date = page.getByRole('main').locator('h1 + p time');
		await expect(date).toHaveAttribute('datetime', today());
		const day = addDays(today(), -7);
		await page.goto(`/progres?zi=${day}`, { waitUntil: 'networkidle' });
		await expect(date).toHaveAttribute('datetime', day);
		await expect(page.locator(`time[datetime="${day}"]`)).toHaveCount(1);
		await expect(plus).toHaveAttribute('href', `/adauga?zi=${day}`);
		await plus.tap();
		await expect(page).toHaveURL(`/adauga?zi=${day}`);
		await expect(page.getByText(/^Pentru /)).toBeVisible();
		await page.goBack();
		await expect(date).toHaveAttribute('datetime', day);
		await open(page);
		await expect(headings(page)).toHaveText(['Mușchi lucrați']);
		await expect(page.getByText('Nimic lucrat în această zi.')).toBeVisible();
		await expectAccessible(page);
	});

	test('this week and the one before', async ({ page, server }) => {
		const [monday] = weekOf(today());
		const now = [...new Set([monday, today()])];
		for (const day of now) await seedDay(server.url, day, 4, 11);
		await seedDay(server.url, addDays(monday, -1), 3, 5);
		await seedDay(server.url, addDays(monday, -7), 2, 5);
		await seedDay(server.url, addDays(monday, -8), 9, 40);
		await open(page);
		await expect(headings(page)).toHaveText([
			'Mușchi lucrați',
			'Săptămâna asta',
			'Mușchi',
			'Exerciții'
		]);
		const week = section(page, 'Săptămâna asta').getByRole('listitem');
		await expect(week).toHaveText([
			new RegExp(`^\\s*${now.length}\\s+din 7 zile active\\s+săptămâna trecută: 2\\s*$`),
			new RegExp(`^\\s*${now.length * 4}\\s+seturi\\s+săptămâna trecută: 5\\s*$`),
			new RegExp(`^\\s*${now.length * 11}\\s+min\\s+săptămâna trecută: 10\\s*$`)
		]);
		await expectAccessible(page);
	});

	test('a week that has just begun', async ({ page, server }) => {
		await seedDay(server.url, addDays(weekOf(today())[0], -1), 3, 5);
		await open(page);
		await expect(section(page, 'Săptămâna asta').getByRole('listitem').first()).toContainText(
			/0\s+din 7 zile active/
		);
	});

	test('the muscles, the least worked first', async ({ page, server }) => {
		const day = today();
		// Chest and, by half, what helps it.
		await lift(server, 'pushup', day, times(5, { reps: 10 }), { clock: false });
		await lift(server, 'pushup', day, times(4, { reps: 10 }), { clock: false, after: 30 });
		await lift(server, 'curl', day, times(25, { reps: 10, weightG: 10_000 }), {
			clock: false,
			after: 60
		});
		await open(page);
		const rows = section(page, 'Mușchi').getByRole('link');
		await expect(rows).toHaveCount(LIMITED_MUSCLES.length);
		await expect(
			section(page, 'Mușchi').getByRole('link', { name: 'Biceps, 25 de seturi din 10' })
		).toBeVisible();
		await expect(
			section(page, 'Mușchi').getByRole('link', { name: 'Triceps, 4,5 seturi din 10' })
		).toBeVisible();
		const names = await rows.evaluateAll((links) => links.map((link) => link.textContent));
		const sets = names.map((name) => Number(/([\d,]+)/.exec(name)![1].replace(',', '.')));
		expect(sets).toEqual([...sets].sort((a, b) => a - b));
		const labels = LIMITED_MUSCLES.map((muscle) => MUSCLE_LABELS[muscle]);
		const zeros = names.filter((_, n) => sets[n] === 0).map((name) => name.trim().split(', ')[0]);
		expect(zeros).toEqual(labels.filter((label) => zeros.includes(label)));

		const inside = async (row: Locator) => {
			const outer = await box(row);
			for (const part of await row.locator('[data-value], [data-aim]').all()) {
				const { x, width } = await box(part);
				expect(x + width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
			}
		};
		await inside(rows.last());
		const aimAt = async () => {
			const track = await box(rows.last().locator('[data-track]'));
			const mark = await box(rows.last().locator('[data-aim]'));
			return (mark.x + mark.width / 2 - track.x) / track.width;
		};
		expect(await aimAt()).toBeCloseTo(10 / 25, 1);
		await expect(page.getByText('Linia arată ținta: 10 seturi.')).toBeVisible();
		// The first days say nothing of a whole week.
		await expect(section(page, 'Mușchi').getByText(/în ultimele 7 zile/)).toHaveCount(0);

		expect((await send(server.url, 'PATCH', '/api/settings', { limits: { weekAim: 20 } })).ok).toBe(
			true
		);
		await expect(page.getByText('Linia arată ținta: 20 de seturi.')).toBeVisible();
		expect(await aimAt()).toBeCloseTo(20 / 25, 1);

		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		for (const row of await page.getByRole('main').locator('section a').all()) {
			expect((await box(row)).height).toBeGreaterThanOrEqual(44);
		}
		await section(page, 'Mușchi')
			.getByRole('link', { name: /^Umeri/ })
			.tap();
		await expect(page).toHaveURL('/exercitii?muschi=shoulders');
		await expect(page.getByRole('button', { name: 'Scoate filtrul Umeri' })).toBeVisible();
	});

	test('the exercises and the records', async ({ page, server }) => {
		const old = addDays(today(), -40);
		await lift(server, 'bench', old, [{ reps: 8, weightG: 60_000 }]);
		for (const ago of [3, 2, 1]) {
			await lift(server, 'deadlift', addDays(today(), -ago), [{ reps: 5, weightG: 80_000 }]);
		}
		await lift(server, 'plank', today(), [{ durationMs: 90_000 }]);
		await open(page);
		await expect(section(page, 'Exerciții').getByRole('link')).toHaveText([
			/^\s*Barbell deadlift from blocks\s+Record: 80 kg × 5\s+3 ori, ultima dată ieri\s*$/,
			/^\s*Forearm plank\s+Record: 1:30\s+o dată, azi\s*$/,
			new RegExp(`^\\s*Barbell bench press\\s+Record: 60 kg × 8\\s+o dată, ${nameOf(old)}\\s*$`)
		]);
		await expect(section(page, 'Exerciții').getByRole('link').first()).toHaveAttribute(
			'href',
			'/progres/deadlift'
		);
		await expectAccessible(page);
	});

	test('a record follows what another page does', async ({ page, server }) => {
		const { setIds } = await lift(server, 'pushup', today(), [
			{ reps: 12 },
			{ reps: 9 },
			{ reps: 7 }
		]);
		await open(page);
		const record = section(page, 'Exerciții').getByRole('link');
		await expect(record).toContainText('12 repetări');
		const at = Date.now();
		await patch(server.url, `/api/sets/${setIds[0]}`, { reps: 8, at });
		await expect(record).toContainText('9 repetări', { timeout: 3000 });
		await patch(server.url, `/api/sets/${setIds[1]}`, { deletedAt: at, at });
		await expect(record).toContainText('8 repetări', { timeout: 3000 });
	});

	test('three years', async ({ page, server }) => {
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
		seedYears(db, { today: today(), tz: TZ });
		db.close();
		await open(page);
		await expect(section(page, 'Exerciții').getByRole('link')).toHaveCount(10);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);

		// Another month leaves the rest where it was.
		const before = await section(page, 'Săptămâna asta').innerText();
		await showMonth(page);
		await button(page, 'Luna trecută').tap();
		await expect(page).toHaveURL(/luna=/);
		expect(await section(page, 'Săptămâna asta').innerText()).toBe(before);
	});
});

test.describe('one exercise over time', () => {
	const slider = (page: Page) => page.getByRole('slider');
	const title = (page: Page) => headings(page).first();
	const ago = (days: number) => addDays(today(), -days);
	/** As the page says it: with the year only when it isn't that of the last point. */
	const date = (day: string, last = today()) =>
		`${nameOf(day)}${day.slice(0, 4) === last.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`}`;

	/** Straight into the database, `count` days with one set each, the last one today. */
	function seedLine(server: Server, count: number, step: number) {
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
		for (let n = 0; n < count; n++) {
			const day = ago((count - 1 - n) * step);
			const at = atTime(day, '11:00', TZ);
			const id = (kind: number) => `${kind}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
			db.prepare(
				`INSERT INTO entries (id, exercise_id, exercise_name, log_type, load, day, started_at, finished_at, created_at, updated_at)
				 VALUES (?, 'bench', 'x', 'weight_reps', 'barbell', ?, ?, ?, ?, ?)`
			).run(id(1), day, at, at + MIN, at, at);
			db.prepare(
				'INSERT INTO sets (id, entry_id, reps, weight_g, created_at, updated_at) VALUES (?, ?, 10, ?, ?, ?)'
			).run(id(2), id(1), 100_000 + n * 2500, at, at);
		}
		db.close();
	}

	test('a line, its range and its measure', async ({ page, server }) => {
		await lift(server, 'deadlift', ago(200), [{ reps: 5, weightG: 30_000 }]);
		await lift(server, 'deadlift', ago(60), [{ reps: 5, weightG: 40_000 }]);
		await lift(server, 'deadlift', ago(10), [
			{ reps: 5, weightG: 50_000 },
			{ reps: 10, weightG: 45_000 }
		]);
		await lift(server, 'deadlift', ago(2), [{ reps: 3, weightG: 65_000 }]);
		await open(page);
		await section(page, 'Exerciții').getByRole('link').tap();
		await expect(page).toHaveURL('/progres/deadlift');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'Barbell deadlift from blocks'
		);
		await expect(title(page)).toHaveText('Cel mai greu set');
		await expect(slider(page)).toHaveAccessibleName('Cel mai greu set');
		await expect(slider(page)).toHaveAttribute('aria-valuemax', '3');
		await expect(slider(page)).toHaveAttribute('aria-valuetext', `${date(ago(2))}: 65 kg`);
		await expect(
			page.getByText(/^De la 40 kg pe .* la 65 kg pe .*\. Cel mai mult: 65 kg\.$/)
		).toHaveCount(1);
		await expectAccessible(page);

		await page.getByRole('radio', { name: '1 an' }).tap();
		await expect(page).toHaveURL('/progres/deadlift?zile=365');
		await expect(slider(page)).toHaveAttribute('aria-valuemax', '4');
		await page.getByRole('radio', { name: 'Total ridicat' }).tap();
		await expect(page).toHaveURL('/progres/deadlift?zile=365&masura=total');
		await expect(title(page)).toHaveText('Total ridicat');
		await expect(slider(page)).toHaveAttribute('aria-valuetext', /: 195 kg$/);
		await page.reload({ waitUntil: 'networkidle' });
		await expect(page.getByRole('radio', { name: 'Total ridicat' })).toBeChecked();
		await expect(slider(page)).toHaveAttribute('aria-valuemax', '4');

		// The axis covers the range up to today, or everything.
		const ends = slider(page).locator('text[y="214"]');
		const from = ago(364);
		await expect(ends).toHaveText([date(from), date(today(), from)]);
		await page.getByRole('radio', { name: 'Tot', exact: true }).tap();
		await expect(page).toHaveURL('/progres/deadlift?zile=tot&masura=total');
		await expect(ends).toHaveText([date(ago(200)), date(today(), ago(200))]);
		await expect(slider(page)).toHaveAttribute('aria-valuemax', '4');
		await slider(page).press('ArrowLeft');
		// 5 × 50 kg and 10 × 45 kg.
		await expect(slider(page)).toHaveAttribute('aria-valuetext', /: 700 kg$/);

		await open(page, '/progres/deadlift?zile=7&masura=altceva');
		await expect(page.getByRole('radio', { name: '90 zile' })).toBeChecked();
		await expect(title(page)).toHaveText('Cel mai greu set');
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(page).toHaveURL('/progres');
	});

	test('a point is chosen by finger, mouse and keys', async ({ page, server }) => {
		seedLine(server, 5, 7);
		await open(page, '/progres/bench');
		const chosen = (n: number) =>
			expect(slider(page)).toHaveAttribute(
				'aria-valuetext',
				`${date(ago((4 - n) * 7))}: ${['100', '102,5', '105', '107,5', '110'][n]} kg`
			);
		await chosen(4);
		await expect(page.locator('[data-dot]')).toHaveCount(5);
		const dot = async (n: number) => {
			const { x, y, width } = await box(page.locator('[data-dot]').nth(n));
			return { x: x + width / 2, y };
		};
		const area = await box(slider(page));
		await page.touchscreen.tap((await dot(1)).x + 9, area.y + 60);
		await chosen(1);
		await expect(page.getByText('102,5 kg', { exact: true })).toBeVisible();
		await page.mouse.move((await dot(3)).x - 5, area.y + 100);
		await chosen(3);
		await slider(page).focus();
		await page.keyboard.press('ArrowLeft');
		await chosen(2);
		await page.keyboard.press('Home');
		await chosen(0);
		await page.keyboard.press('ArrowLeft');
		await chosen(0);
		await page.keyboard.press('End');
		await chosen(4);

		await page.setViewportSize({ width: 390, height: 500 });
		const now = await box(slider(page));
		await swipe(page, { x: (await dot(1)).x, y: now.y + 150 }, -140);
		await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(50);
		await chosen(4);
	});

	test('each kind of exercise', async ({ page, server }) => {
		const kinds = [
			['pushup', 'Cele mai multe repetări', [{ reps: 12 }], [{ reps: 15 }], '15 repetări'],
			['plank', 'Cel mai lung', [{ durationMs: 60_000 }], [{ durationMs: 90_000 }], '1:30'],
			[
				'suitcase',
				'Cel mai lung',
				[{ durationMs: 60_000, weightG: 10_000 }],
				[{ durationMs: 75_000, weightG: 12_000 }],
				'1:15 cu 12 kg'
			]
		] as const;
		for (const [id, name, before, after, value] of kinds) {
			await lift(server, id, ago(9), [...before]);
			await lift(server, id, ago(3), [...after]);
			await open(page, `/progres/${id}`);
			await expect(title(page)).toHaveText(name);
			await expect(slider(page)).toHaveAttribute('aria-valuetext', `${date(ago(3))}: ${value}`);
			await expect(page.getByRole('radio')).toHaveCount(4);
		}
		await lift(server, 'walk', ago(15), [{ durationMs: 30 * MIN }], { clock: false });
		await lift(server, 'walk', today(), [{ durationMs: 35 * MIN }], { clock: false });
		await open(page, '/progres/walk');
		await expect(title(page)).toHaveText('Minute pe săptămână');
		const [monday] = weekOf(today());
		await expect(slider(page)).toHaveAttribute(
			'aria-valuetext',
			`săptămâna din ${date(monday)}, până azi: 35 min`
		);
		// The summary leaves this week out.
		await expect(
			page.getByText(/ la 0 min în săptămâna din .*\. Cel mai mult: 30 min\.$/)
		).toHaveCount(1);
		await slider(page).press('ArrowLeft');
		await expect(slider(page)).toHaveAttribute('aria-valuetext', /: 0 min$/);
	});

	test('one point, none, never, unknown', async ({ page, server }) => {
		await lift(server, 'bench', ago(40), [{ reps: 5, weightG: 65_000 }]);
		await open(page, '/progres/bench');
		await expect(page.getByText('65 kg', { exact: true })).toBeVisible();
		await expect(slider(page)).toHaveCount(0);
		await expect(page.getByRole('main').locator('svg[height="220"]')).toHaveCount(0);
		await page.getByRole('radio', { name: '30 zile' }).tap();
		await expect(page.getByText('Nimic în ultimele 30 de zile.')).toBeVisible();
		await expectAccessible(page);
		await button(page, 'Vezi 1 an').tap();
		await expect(page).toHaveURL('/progres/bench?zile=365');
		await expect(page.getByText('65 kg', { exact: true })).toBeVisible();

		await open(page, '/progres/ohp');
		await expect(page.getByText('Încă nicio înregistrare.')).toBeVisible();
		expect((await page.goto('/progres/altceva'))!.status()).toBe(404);
		const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
		db.exec("UPDATE entries SET exercise_id = 'altceva', exercise_name = 'Vechi'");
		db.close();
		await open(page, '/progres/altceva');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vechi');
		await expect(page.getByText('65 kg', { exact: true })).toBeVisible();
	});

	test('days with and without the bar are two lines', async ({ page, server }) => {
		for (const [days, weightG] of [
			[9, 10_000],
			[6, 12_000],
			[3, 14_000]
		]) {
			await lift(server, 'suitcase', ago(days), [{ weightG, durationMs: weightG }]);
		}
		const mark = (sql: string) => {
			const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
			db.exec(`UPDATE entries SET bar_counted = ${sql}`);
			db.close();
		};
		await open(page, '/progres/suitcase');
		await expect(page.getByText(/^Graficul nu include/)).toHaveCount(0);
		mark(`day <> '${ago(9)}'`);
		await page.reload();
		await expect(page.getByText('Graficul nu include zilele notate fără bară.')).toBeVisible();
		await expect(slider(page)).toHaveAttribute('aria-valuemax', '2');
		mark(`day = '${ago(9)}'`);
		await page.reload();
		await expect(page.getByText('Graficul nu include zilele notate cu bară.')).toBeVisible();
	});

	test('all entries, with JavaScript off too', async ({ page, server, browser }) => {
		seedLine(server, 70, 1);
		const { id } = await lift(server, 'bench', today(), [{ reps: 3, weightG: 50_000 }], {
			after: 60
		});
		await patch(server.url, `/api/entries/${id}`, { note: 'x', at: Date.now() });
		await open(page, '/exercitii/bench');
		await page.getByRole('link', { name: 'Vezi progresul' }).tap();
		await expect(page).toHaveURL('/progres/bench');
		const entries = section(page, 'Toate dățile').getByRole('link');
		await expect(entries).toHaveCount(50);
		await expect(entries.first()).toHaveText(
			new RegExp(`^\\s*${formatDate(today())}\\s*1 × 3 cu 50 kg\\s*Notă\\s*$`)
		);
		await button(page, 'Arată încă 21').tap();
		await expect(entries).toHaveCount(71);
		await expect(entries.nth(50)).toBeFocused();
		await entries.first().tap();
		await expect(page).toHaveURL(new RegExp(id));

		const context = await browser.newContext({ baseURL: server.url, javaScriptEnabled: false });
		const plain = await context.newPage();
		await plain.goto('/progres/bench');
		expect((await plain.locator('polyline').getAttribute('points'))!.split(' ')).toHaveLength(70);
		await context.close();
	});

	for (const count of [2, 150]) {
		test(`${count} points fit at 360 px`, async ({ page, server }) => {
			seedLine(server, count, count === 2 ? 80 : 2);
			await page.setViewportSize({ width: 360, height: 800 });
			await open(page, '/progres/bench?zile=365&masura=total');
			await expect(slider(page)).toHaveAttribute('aria-valuemax', String(count));
			await expect(page.locator('[data-dot]')).toHaveCount(count === 2 ? 2 : 0);
			const area = await box(slider(page));
			const labels = await Promise.all(
				(await slider(page).locator('text').all()).map((label) => box(label))
			);
			for (const [n, a] of labels.entries()) {
				expect(a.x).toBeGreaterThanOrEqual(area.x);
				expect(a.x + a.width).toBeLessThanOrEqual(area.x + area.width + 0.5);
				expect(a.y + a.height).toBeLessThanOrEqual(area.y + area.height);
				for (const b of labels.slice(n + 1)) {
					const apart =
						a.x + a.width <= b.x ||
						b.x + b.width <= a.x ||
						a.y + a.height <= b.y ||
						b.y + b.height <= a.y;
					expect(apart).toBe(true);
				}
			}
			await expectNoSidewaysScroll(page);
			await expectAccessible(page);
		});
	}
});
