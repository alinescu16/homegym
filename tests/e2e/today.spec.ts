import type { Locator, Page } from '@playwright/test';
import type { AppState } from '../../src/lib/domain/log';
import { addDays, atTime, dayOf, weekOf } from '../../src/lib/domain/day';
import { formatDate, formatDateIn } from '../../src/lib/domain/format';
import { expect, test } from './fixtures';
import {
	box,
	eveningTz,
	expectAccessible,
	expectNoSidewaysScroll,
	expectStill,
	patch,
	pick,
	pressMain,
	readLog,
	seedEntry,
	showMonth
} from './helpers';

const TZ = eveningTz();
test.setTimeout(60_000);
test.use({ serverEnv: { APP_TZ: TZ } });

const MIN = 60_000;
const PUSHUP = 'Fast incline push-up';
const DEADLIFT = 'Barbell deadlift from blocks';

const today = () => dayOf(Date.now(), TZ);
const open = (page: Page, path = '/') => page.goto(path, { waitUntil: 'networkidle' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string | RegExp) =>
	page.getByRole('main').getByRole('link', { name, exact: true });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const done = (page: Page) =>
	page.getByRole('list', { name: 'Exerciții făcute' }).getByRole('listitem');
const week = (page: Page) => region(page, 'Calendar');
const isAmber = (element: Element) => element.classList.contains('bg-primary');

/** `count` sets, evenly spread between two times of a day. */
function entryAt(
	day: string,
	from: string,
	to: string,
	exerciseId: string,
	set: { reps: number; weightG?: number },
	count = 3
) {
	const [start, end] = [atTime(day, from, TZ), atTime(day, to, TZ)];
	const step = (end - 30_000 - start) / Math.max(1, count - 1);
	return {
		exerciseId,
		startedAt: start,
		finished: true,
		sets: Array.from({ length: count }, (_, n) => {
			const stoppedAt = n === count - 1 ? end : start + n * step + 30_000;
			return { startedAt: start + n * step, stoppedAt, ...set };
		})
	};
}
const deadlifts = (day = today()) =>
	entryAt(day, '11:05', '11:13', 'deadlift', { reps: 5, weightG: 60_000 });
const pushups = (day = today()) => entryAt(day, '16:02', '16:08', 'pushup', { reps: 10 });

test.describe('Azi', () => {
	test('empty', async ({ page }) => {
		await open(page);
		await expect(page.getByText('Încă nimic azi. Și trei seturi contează.')).toBeVisible();
		const add = link(page, 'Adaugă exercițiu');
		expect(await add.evaluate(isAmber)).toBe(true);
		for (const name of ['Recente', 'Făcut azi', 'Mușchi lucrați']) {
			await expect(region(page, name)).toHaveCount(0);
		}
		await expect(page.getByText(/^Apasă \+/)).toHaveCount(0);
		await expect(week(page)).toContainText('0 zile active din 7');
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await add.tap();
		await expect(page).toHaveURL('/adauga');
	});

	test('two taps from opening to a running set', async ({ page, server }) => {
		const day = addDays(today(), -1);
		for (const [index, id] of ['walk', 'plank', 'goblet', 'floorpress', 'pushup'].entries()) {
			await seedEntry(server.url, entryAt(day, `1${index}:00`, `1${index}:03`, id, { reps: 8 }));
		}
		// Again: still one row.
		await seedEntry(server.url, entryAt(day, '18:00', '18:03', 'pushup', { reps: 9 }));
		await open(page);
		const recent = region(page, 'Recente').getByRole('button');
		await expect(recent).toHaveCount(4);
		await expect(recent.first()).toHaveAccessibleName(PUSHUP);
		await expect(region(page, 'Recente')).not.toContainText(/walk/i);
		await recent.first().tap();
		await button(page, 'Start').tap();
		await expect(button(page, 'Stop')).toBeVisible();
		await expect(page.getByRole('timer', { name: 'Set' })).toContainText('0:0');
	});

	test('what was done, with one total and the muscles', async ({ page, server }) => {
		const later = await seedEntry(server.url, pushups());
		const first = await seedEntry(server.url, deadlifts());
		await patch(server.url, `/api/entries/${later.id}`, { note: 'mai lent', at: Date.now() });
		await open(page);
		await expect(done(page)).toHaveCount(2);
		const [one, two] = [done(page).nth(0), done(page).nth(1)];
		await expect(one).toContainText('11:05');
		await expect(one).toContainText(DEADLIFT);
		await expect(one).toContainText('3 × 5 cu 60 kg');
		await expect(one.getByText('Notă', { exact: true })).toHaveCount(0);
		await expect(two).toContainText('16:02');
		await expect(two).toContainText('3 × 10');
		await expect(two.getByText('Notă', { exact: true })).toBeVisible();
		await expect(page.getByText('6 seturi · 14 min de lucru')).toHaveCount(1);
		await expect(page.getByText(/Încă nimic/)).toHaveCount(0);

		const { exercises } = (await (await fetch(`${server.url}/api/state`)).json()) as AppState;
		const expected = new Set([...exercises.deadlift.main, ...exercises.pushup.main]);
		const muscles = region(page, 'Mușchi lucrați').getByRole('listitem');
		await expect(muscles).toHaveCount(expected.size);
		await expect(region(page, 'Mușchi lucrați')).toContainText(/Piept\s*3/);
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await one.getByRole('link').tap();
		await expect(page).toHaveURL(new RegExp(`/log/${first.id}`));
	});

	test('an open entry is continued', async ({ page, server }) => {
		const startedAt = Date.now() - 2 * MIN;
		const { id } = await seedEntry(server.url, {
			exerciseId: 'pushup',
			startedAt,
			sets: [{ startedAt, stoppedAt: startedAt + 30_000, reps: 9 }]
		});
		await open(page);
		const go = link(page, `Continuă: ${PUSHUP} Pauză`);
		await expect(go.getByRole('timer')).toHaveText(/Pauză\s*1:[345]\d/);
		expect(await go.evaluate(isAmber)).toBe(true);
		expect(await link(page, 'Adaugă exercițiu').evaluate(isAmber)).toBe(true);
		// It is above already.
		await expect(region(page, 'Recente')).toHaveCount(0);
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await go.tap();
		await expect(page).toHaveURL(`/log/${id}?exercise=pushup`);
		await expect(button(page, 'Start')).toBeVisible();
	});

	test('a set that only runs has its place', async ({ page, server }) => {
		const startedAt = Date.now() - 20_000;
		await seedEntry(server.url, { exerciseId: 'pushup', startedAt, sets: [{ startedAt }] });
		await open(page);
		await expect(done(page)).toContainText(['primul set e pornit']);
		const clock = link(page, `Continuă: ${PUSHUP} Set`).getByRole('timer');
		await expect(clock).toHaveText(/Set\s*0:[23]\d/);
		const before = await clock.textContent();
		await expect(clock).not.toHaveText(before!);
		await expectAccessible(page);
	});

	test('a set logged with the server down counts too', async ({ page, context, server }) => {
		await seedEntry(server.url, deadlifts());
		await open(page);
		await expect(page.getByText('3 seturi · 8 min de lucru')).toBeVisible();
		const second = await context.newPage();
		await open(second, '/log/11111111-1111-4111-8111-111111111111?exercise=pushup');
		await server.stop();
		await pressMain(second, 'Start');
		await pressMain(second, 'Stop');
		await expect(done(page)).toHaveCount(2);
		await expect(done(page).nth(1)).toContainText(/1 × \d+/);
		await expect(page.getByText(/^4 seturi · [89] min de lucru$/)).toBeVisible();
	});

	test('a change on another device shows within 3 s', async ({ page, browser, server }) => {
		const { id } = await seedEntry(server.url, deadlifts());
		await open(page);
		const other = await browser.newContext({ baseURL: server.url, hasTouch: true });
		const second = await other.newPage();
		await open(second, `/log/${id}`);
		await second.getByRole('list', { name: 'Seturi' }).getByRole('button').first().tap();
		const drawer = second.getByRole('dialog');
		await pick(second, 'Repetări', '6', drawer);
		await expect(done(page)).toContainText(['6, 5, 5 cu 60 kg'], { timeout: 3000 });
		await other.close();
	});

	test('the marks of the week', async ({ page, server }) => {
		const days = weekOf(today());
		const past = days.filter((day) => day <= today());
		// The first day is full, with 41 minutes, and the others are active.
		for (const [index, day] of past.entries()) {
			const [to, count] = index === 0 ? ['11:41', 9] : ['11:06', 3];
			await seedEntry(
				server.url,
				entryAt(day, '11:00', String(to), 'pushup', { reps: 8 }, Number(count))
			);
		}
		await open(page);
		const count = past.length;
		await expect(week(page)).toContainText(
			count === 1 ? '1 zi activă din 7' : `${count} zile active din 7`
		);
		const marks = week(page).getByRole('listitem');
		await expect(marks).toHaveCount(7);
		const chosen = marks.getByRole('button');
		await expect(chosen).toHaveCount(past.length);
		const nameOf = (day: string) => formatDate(day).split(', ')[1];
		const names = past.map(
			(day, index) => `${nameOf(day)}, ${index === 0 ? '9 seturi, 41 min' : '3 seturi, 6 min'}`
		);
		for (const [index, name] of names.entries()) {
			await expect(marks.nth(index).getByRole('button')).toHaveAccessibleName(name);
		}
		await expect(marks.nth(0).locator('[data-kind="full"] [data-dot]')).toHaveCount(1);
		await expect(marks.locator('[data-dot]')).toHaveCount(1);
		await expect(marks.locator('[aria-current="date"]')).toHaveCount(1);
		for (const mark of await chosen.all()) {
			const { width, height } = (await mark.boundingBox())!;
			expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
		}
		await expectAccessible(page);
		if (past.length > 1) {
			await button(page, names.at(-2)!).tap();
			await expect(page).toHaveURL(`/?zi=${addDays(today(), -1)}`);
			await expect(button(page, names.at(-2)!)).toHaveAttribute('aria-pressed', 'true');
			await button(page, 'Înapoi la azi').tap();
			await expect(page).toHaveURL('/');
		}
	});
});

test.describe('the round "+"', () => {
	/** Where it stands: 16 px from the right, and from the tabs or the bottom. */
	async function expectInCorner(page: Page, add: Locator, tablet: boolean) {
		const { x, y, width, height } = await box(add);
		expect([width, height]).toEqual([60, 60]);
		const viewport = page.viewportSize()!;
		expect(viewport.width - (x + width)).toBe(16);
		const tabs = await box(page.locator('[data-shell="tabs"]'));
		expect((tablet ? viewport.height : tabs.y) - (y + height)).toBe(16);
	}

	test('stays in its corner, and the last row ends above it', async ({ page, server }, {
		project
	}) => {
		for (const id of ['walk', 'plank', 'goblet', 'floorpress', 'pushup', 'deadlift', 'dip']) {
			await seedEntry(server.url, entryAt(today(), '10:00', '10:05', id, { reps: 8 }));
		}
		await page.setViewportSize({ width: page.viewportSize()!.width, height: 640 });
		const day = addDays(today(), -1);
		for (const id of ['walk', 'plank', 'goblet', 'floorpress', 'pushup', 'deadlift', 'dip']) {
			await seedEntry(server.url, entryAt(day, '10:00', '10:05', id, { reps: 8 }));
		}
		for (const [path, name] of <[string, string | RegExp][]>[
			['/', 'Adaugă exercițiu'],
			[`/?zi=${day}`, 'Adaugă la această zi'],
			['/progres', /^Adaugă un exercițiu făcut, /]
		]) {
			await open(page, path);
			const add = link(page, name);
			await expect(add).toHaveText('');
			await expectInCorner(page, add, project.name === 'tablet');
			await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
			await expectInCorner(page, add, project.name === 'tablet');
			const last = await page
				.getByRole('main')
				.evaluate((main) =>
					Math.max(
						...[...main.querySelectorAll('[data-screen]:not([inert]) :is(li, p)')].map(
							(e) => e.getBoundingClientRect().bottom
						)
					)
				);
			expect(last).toBeLessThanOrEqual((await box(add)).y);
		}
	});

	test('no toast and no line about the connection covers it', async ({ page, server }, {
		project
	}) => {
		const { id } = await seedEntry(server.url, pushups());
		await open(page, `/log/${id}`);
		await button(page, 'Șterge exercițiul').tap();
		await expect(page).toHaveURL('/');
		const undo = button(page, 'Anulează');
		await expect(undo).toBeVisible();
		await expectStill(page);
		const add = link(page, 'Adaugă exercițiu');
		const toast = await box(page.locator('[data-slot="toast"]'));
		const { y } = await box(add);
		expect(toast.y + toast.height).toBeLessThanOrEqual(y);

		// The set waits for the app: the button moves above the line that says so.
		await button(page, 'Anulează').tap();
		const second = await page.context().newPage();
		await open(second, '/log/11111111-1111-4111-8111-111111111111?exercise=pushup');
		await server.stop();
		await pressMain(second, 'Start');
		const line = page.locator('[data-shell="waiting"]');
		await expect(line).toBeVisible({ timeout: 15_000 });
		const [bar, moved] = [await box(line), await box(add)];
		expect(bar.y - (moved.y + moved.height)).toBe(16);
		if (project.name === 'phone') expect(moved.y).toBeLessThan(y);
	});
});

test.describe('another day', () => {
	const title = (page: Page) => page.getByRole('heading', { level: 1 });
	const calendarDay = (page: Page, day: string) =>
		page.getByRole('grid').locator(`button[data-value="${day}"]`);

	test('the days, one after another', async ({ page, server }) => {
		const [yesterday, before] = [addDays(today(), -1), addDays(today(), -2)];
		await seedEntry(server.url, deadlifts(before));
		await open(page, `/?zi=${yesterday}`);
		await expect(title(page)).toHaveText('Ieri');
		await expect(page.getByText('Nimic în această zi.')).toBeVisible();
		await expect(link(page, 'Adaugă la această zi')).toHaveAttribute(
			'href',
			`/adauga?zi=${yesterday}`
		);
		await expectAccessible(page);
		// What is only of today isn't here.
		await expect(link(page, 'Planifică o sesiune')).toHaveCount(0);
		await expect(region(page, 'Recente')).toHaveCount(0);
		await showMonth(page);
		if (before.slice(0, 7) !== yesterday.slice(0, 7)) await button(page, 'Luna trecută').tap();
		await calendarDay(page, before).tap();
		await expect(page).toHaveURL(`/?zi=${before}`);
		await expect(title(page)).toHaveText(formatDate(before));
		await expect(done(page)).toHaveCount(1);
		await expect(page.getByText('3 seturi · 8 min de lucru')).toBeVisible();
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		if (before.slice(0, 7) !== yesterday.slice(0, 7)) await button(page, 'Luna viitoare').tap();
		await calendarDay(page, yesterday).tap();
		await expect(page).toHaveURL(`/?zi=${yesterday}`);
		await expect(calendarDay(page, yesterday).locator('xpath=..')).toHaveAttribute(
			'aria-selected',
			'true'
		);
	});

	test('only days that have passed, and the old addresses', async ({ page }) => {
		for (const day of [addDays(today(), 1), '2026-02-30', 'abc']) {
			await open(page, `/?zi=${day}`);
			await expect(title(page), day).toHaveText('Azi');
			await open(page, `/zi/${day}`);
			await expect(title(page), day).toHaveText('Azi');
		}
		const old = addDays(today(), -5);
		await open(page, `/zi/${old}`);
		await expect(page).toHaveURL(`/?zi=${old}`);
		await expect(title(page)).toHaveText(formatDateIn(old, today()));
	});

	test('the week is that of the chosen day, and the month comes back to it', async ({
		page,
		server
	}) => {
		const old = addDays(`${today().slice(0, 7)}-01`, -10);
		await seedEntry(server.url, deadlifts(old));
		await open(page);
		const entries = await page.evaluate(() => history.length);
		await showMonth(page);
		await button(page, 'Luna trecută').tap();
		await expect(page).toHaveURL(`/?luna=${old.slice(0, 7)}`);
		await expect(title(page)).toHaveText('Azi');
		await expect(calendarDay(page, old)).toHaveAttribute('data-kind', 'active');
		await calendarDay(page, old).tap();
		await expect(page).toHaveURL(`/?zi=${old}&luna=${old.slice(0, 7)}`);
		await expect(title(page)).toHaveText(formatDateIn(old, today()));
		await expect(done(page)).toHaveCount(1);
		await expect(calendarDay(page, old)).toBeVisible();
		await button(page, 'Luna viitoare').tap();
		await expect(page).toHaveURL(`/?zi=${old}&luna=${today().slice(0, 7)}`);
		await button(page, 'Arată doar săptămâna').tap();
		await expect(page).toHaveURL(`/?zi=${old}&luna=${old.slice(0, 7)}`);
		const marks = page.getByRole('list', { name: 'Săptămâna' }).getByRole('button');
		await expect(marks).toHaveCount(7);
		await expect(marks.and(page.locator('[aria-pressed="true"]'))).toHaveAccessibleName(
			`${formatDateIn(old, old).split(', ')[1]}, 3 seturi, 8 min`
		);
		expect(await page.evaluate(() => history.length)).toBe(entries);
		await page.reload({ waitUntil: 'networkidle' });
		await expect(title(page)).toHaveText(formatDateIn(old, today()));
		await button(page, 'Înapoi la azi').tap();
		await expect(title(page)).toHaveText('Azi');
		await expect(page).toHaveURL('/');
	});

	test('is filled, corrected and emptied', async ({ page }) => {
		const day = addDays(today(), -3);
		await open(page, `/?zi=${day}`);
		await link(page, 'Adaugă la această zi').tap();
		await expect(page).toHaveURL(`/adauga?zi=${day}`);
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(page).toHaveURL(`/?zi=${day}`);
		await link(page, 'Adaugă la această zi').tap();
		await page.getByRole('button', { name: PUSHUP }).first().tap();
		await pick(page, 'Repetări', '8');
		for (const n of [1, 2, 3]) {
			await pressMain(page, 'Salvează setul');
			await expect(page.getByText(`Setul ${n} salvat`)).toBeVisible();
		}
		await button(page, 'Gata exercițiul').tap();
		await button(page, 'Gata').tap();
		await expect(page).toHaveURL(`/?zi=${day}`);
		await expect(done(page)).toContainText(['3 × 8']);
		await expect(page.getByText('3 seturi · 6 min de lucru')).toBeVisible();

		await done(page).getByRole('link').tap();
		const rows = page.getByRole('list', { name: 'Seturi' }).getByRole('button');
		for (const n of [0, 1, 2]) {
			await rows.nth(n).tap();
			const drawer = page.getByRole('dialog', { name: `Setul ${n + 1}` });
			await pick(page, 'Repetări', '10', drawer);
			await drawer.getByRole('button', { name: 'Gata', exact: true }).tap();
			await expect(drawer).toBeHidden();
		}
		await page.getByRole('link', { name: 'Înapoi' }).tap();
		await expect(page).toHaveURL(`/?zi=${day}`);
		await expect(done(page)).toContainText(['3 × 10']);

		await done(page).getByRole('link').tap();
		await button(page, 'Șterge exercițiul').tap();
		await expect(page).toHaveURL(`/?zi=${day}`);
		await expect(page.getByText('Nimic în această zi.')).toBeVisible();
	});

	test('an entry stays whole on the day it began', async ({ page, server }) => {
		const first = addDays(today(), -2);
		const [from, to] = [atTime(first, '23:55', TZ), atTime(addDays(first, 1), '00:20', TZ)];
		const { id } = await seedEntry(server.url, {
			exerciseId: 'pushup',
			startedAt: from,
			sets: [
				{ startedAt: from, stoppedAt: from + 30_000, reps: 10 },
				{ startedAt: to - 30_000, stoppedAt: to, reps: 10 }
			],
			finished: true
		});
		expect((await readLog(server.url, id))?.day).toBe(first);
		await open(page, `/?zi=${first}`);
		await expect(done(page)).toContainText(['23:55']);
		await expect(page.getByText('2 seturi · 25 min de lucru')).toBeVisible();
		await open(page, `/?zi=${addDays(first, 1)}`);
		await expect(page.getByText('Nimic în această zi.')).toBeVisible();
	});
});
