import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	expectAccessible,
	expectNoSidewaysScroll,
	pick,
	pressMain,
	readLog,
	seedEntry
} from './helpers';

test.setTimeout(60_000);

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

type Seed = Parameters<typeof seedEntry>[1];
type Sets = Omit<Seed['sets'][number], 'startedAt' | 'stoppedAt'>[];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const list = (page: Page) => page.getByRole('list', { name: 'Seturi' });
const row = (page: Page, number: number) =>
	list(page)
		.getByRole('listitem')
		.filter({ hasText: new RegExp(`^${number}\\.`) });
const badge = (page: Page) => list(page).locator('[data-slot=badge]');
const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });

/** The numbers of the sets with a badge, upwards. */
const records = async (page: Page) =>
	(
		await list(page)
			.getByRole('listitem')
			.filter({ has: page.locator('[data-slot=badge]') })
			.allTextContents()
	)
		.map((text) => parseInt(text))
		.sort((a, b) => a - b);

/** Sets of 30 s, a minute apart. */
const seed = (url: string, startedAt: number, sets: Sets, rest: Omit<Seed, 'startedAt' | 'sets'>) =>
	seedEntry(url, {
		...rest,
		startedAt,
		sets: sets.map((set, n) => {
			const from = startedAt + n * MIN;
			return { startedAt: from, stoppedAt: from + (set.durationMs ?? 30_000), ...set };
		})
	});

const bench = { exerciseId: 'bench', logType: 'weight_reps', load: 'barbell' };
const kg = (weight: number, reps: number) => ({ weightG: weight * 1000, reps });

/** An hour ago or more, finished. */
const before = (url: string, sets: Sets, rest: Omit<Seed, 'startedAt' | 'sets'>, ago = DAY) =>
	seed(url, Date.now() - ago, sets, { finished: true, ...rest });
/** Going on now. */
const today = (url: string, sets: Sets, rest: Omit<Seed, 'startedAt' | 'sets'>) =>
	seed(url, Date.now() - sets.length * MIN, sets, rest);

test('more than ever before has a badge, the same does not', async ({ page, server }) => {
	await before(server.url, [kg(60, 8)], bench);
	const { id } = await today(server.url, [kg(60, 8), kg(60, 9), kg(65, 5)], bench);
	await open(page, `/log/${id}`);
	// The reps of the last one may only be what Stop guessed; the next Start confirms them.
	await expect.poll(() => records(page)).toEqual([2]);
	await pressMain(page, 'Start');
	// Both beat it, only the best says so.
	await expect(badge(page)).toHaveText(['Record']);
	await expect.poll(() => records(page)).toEqual([3]);
	await expect(row(page, 3).getByRole('button', { name: /65 kg.*, record$/ })).toBeVisible();
	await expect(
		page.locator('[role=status], [aria-live]').filter({ hasText: /record/i })
	).toHaveCount(0);
	await expectAccessible(page);
	await expectNoSidewaysScroll(page);
});

test('it follows the wheel, a correction, a delete and its undo', async ({ page, server }) => {
	await before(server.url, [kg(60, 8)], bench);
	const { id } = await today(server.url, [kg(60, 8), kg(60, 9)], bench);
	await open(page, `/log/${id}`);
	await expect(list(page).getByRole('listitem')).toHaveCount(2);
	await pick(page, 'Repetări la setul 2', '8');
	await expect(badge(page)).toHaveCount(0);
	await pick(page, 'Repetări la setul 2', '9');
	await expect(badge(page)).toHaveCount(1);

	// The first set now holds the record, with more weight than the second.
	await row(page, 1).getByRole('button').tap();
	const sheet = page.getByRole('dialog', { name: 'Setul 1', exact: true });
	await pick(page, 'Greutate', '65 kg', sheet);
	await sheet.getByRole('button', { name: 'Gata', exact: true }).tap();
	await expect(sheet).toBeHidden();
	await expect.poll(() => records(page)).toEqual([1]);

	await row(page, 1).getByRole('button').tap();
	await sheet.getByRole('button', { name: 'Șterge setul' }).tap();
	await expect(list(page).getByRole('listitem')).toHaveCount(1);
	await expect.poll(() => records(page)).toEqual([1]);
	await expect(row(page, 1)).toContainText('60 kg');
	await button(page, 'Anulează').tap();
	await expect(list(page).getByRole('listitem')).toHaveCount(2);
	await expect.poll(() => records(page)).toEqual([1]);
	await expect(row(page, 1)).toContainText('65 kg');
});

test('to failure without a number gives no rep record', async ({ page, server }) => {
	await before(server.url, [{ weightG: 60_000, toFailure: true }], bench);
	const { id } = await today(server.url, [kg(60, 5)], bench);
	await open(page, `/log/${id}`);
	await expect(list(page).getByRole('listitem')).toHaveCount(1);
	await expect(badge(page)).toHaveCount(0);
	await pick(page, 'Repetări la setul 1', '6');
	await expect(badge(page)).toHaveCount(0);
});

test('nothing to beat the first time', async ({ page, server }) => {
	const { id } = await today(server.url, [kg(60, 8), kg(80, 8)], bench);
	await open(page, `/log/${id}`);
	await expect(list(page).getByRole('listitem')).toHaveCount(2);
	await expect(badge(page)).toHaveCount(0);
});

test('a set that runs has none until it is stopped', async ({ page, server }) => {
	await before(server.url, [{ durationMs: 1000 }], { exerciseId: 'plank', logType: 'time' });
	await open(page, `/log/${randomUUID()}?exercise=plank`);
	await pressMain(page, 'Start');
	await page.waitForTimeout(2200);
	await expect(button(page, 'Stop')).toBeVisible();
	await expect(badge(page)).toHaveCount(0);
	await pressMain(page, 'Stop');
	await expect(badge(page)).toHaveCount(1);
});

test('reps, time and walks', async ({ page, server }) => {
	const cases: [Omit<Seed, 'startedAt' | 'sets'>, Sets, Sets, number[]][] = [
		[
			{ exerciseId: 'pushup' },
			[{ reps: 15 }],
			[{ reps: 15 }, { toFailure: true }, { reps: 16 }],
			[3]
		],
		[
			{ exerciseId: 'plank', logType: 'time' },
			[{ durationMs: 90_000 }],
			[{ durationMs: 40_000 }, { durationMs: 95_000 }],
			[2]
		],
		[
			{ exerciseId: 'suitcase', logType: 'weight_time', load: 'dumbbell_single' },
			[{ durationMs: 40_000, weightG: 20_000 }],
			[
				{ durationMs: 50_000, weightG: 10_000 },
				{ durationMs: 20_000, weightG: 25_000 }
			],
			[2]
		],
		[
			{ exerciseId: 'walk', logType: 'walk' },
			[{ durationMs: 10_000 }],
			[{ durationMs: 40_000 }],
			[]
		]
	];
	for (const [exercise, old, sets, expected] of cases) {
		await before(server.url, old, exercise);
		const { id } = await before(server.url, sets, exercise, 60 * MIN);
		await open(page, `/log/${id}`);
		await expect(list(page).getByRole('listitem')).toHaveCount(sets.length);
		await expect.poll(() => records(page), exercise.exerciseId).toEqual(expected);
	}
});

test('with and without the weight of the bar are apart', async ({ page, server }) => {
	const dumbbells = { exerciseId: 'dbbench', logType: 'weight_reps', load: 'dumbbell_pair' };
	await before(server.url, [kg(10, 8)], { ...dumbbells, barCounted: false }, 2 * DAY);
	const { id } = await before(server.url, [kg(12, 8)], dumbbells, 60 * MIN);
	await open(page, `/log/${id}`);
	await expect(list(page).getByRole('listitem')).toHaveCount(1);
	await expect(badge(page)).toHaveCount(0);
	await before(server.url, [kg(11, 8)], dumbbells);
	await open(page, `/log/${id}`);
	await expect(badge(page)).toHaveCount(1);
});

test('without the laptop, also after an entry that ended without it', async ({ page, server }) => {
	await before(server.url, [{ reps: 8 }], { exerciseId: 'pushup' });
	const startedAt = Date.now() - 2 * MIN;
	const { id } = await seedEntry(server.url, {
		exerciseId: 'pushup',
		startedAt,
		sets: [{ startedAt, stoppedAt: startedAt + 20_000, reps: 5 }]
	});
	await page.clock.install();
	await open(page, `/log/${id}?exercise=pushup`);
	await expect(badge(page)).toHaveCount(0);
	await server.stop();
	await pressMain(page, 'Start');
	await pressMain(page, 'Stop');
	await pick(page, 'Repetări la setul 2', '12');
	await expect.poll(() => records(page)).toEqual([2]);

	await page.clock.fastForward(16 * MIN);
	await expect(page.getByText(/Exercițiul s-a încheiat la/)).toBeVisible();
	await pressMain(page, 'Start');
	await expect(page).not.toHaveURL(new RegExp(id));
	await pressMain(page, 'Stop');
	await pick(page, 'Repetări la setul 1', '12');
	await expect(badge(page)).toHaveCount(0);
	await pick(page, 'Repetări la setul 1', '13');
	await expect(badge(page)).toHaveCount(1);
});

test('an older entry keeps what it earned then', async ({ page, server }) => {
	await before(server.url, [kg(60, 8)], bench, 3 * DAY);
	const { id } = await before(server.url, [kg(65, 8)], bench, 2 * DAY);
	await before(server.url, [kg(70, 8)], bench);
	await open(page, `/log/${id}`);
	await expect(badge(page)).toHaveText(['Record']);
	await expectAccessible(page);
});

test('reps that Stop guessed give no record until they are confirmed', async ({ page, server }) => {
	await before(server.url, [kg(60, 8), kg(60, 8)], bench);
	await open(page, `/log/${randomUUID()}?exercise=bench`);
	await expect(page.getByText(/^Propunere: 65 kg × 5\./)).toBeVisible();
	await pressMain(page, 'Start');
	await pressMain(page, 'Stop');
	const chosen = page
		.getByRole('listbox', { name: 'Repetări la setul 1' })
		.getByRole('option', { selected: true });
	// What was proposed, not the 8 of last time.
	await expect(chosen).toHaveText(/^5\s*$/);
	await expect(row(page, 1)).toContainText('5 repetări');
	await expect(badge(page)).toHaveCount(0);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(row(page, 1)).toContainText('5 repetări');
	await expect(badge(page)).toHaveCount(0);
	await pick(page, 'Repetări la setul 1', '6');
	await expect.poll(() => records(page)).toEqual([1]);
	await pressMain(page, 'Start');
	await pressMain(page, 'Stop');
	await expect.poll(() => records(page)).toEqual([1]);
});

test('"Gata exercițiul" confirms them too', async ({ page, server }) => {
	await before(server.url, [{ reps: 8 }], { exerciseId: 'pushup' });
	const { id } = await today(server.url, [{ reps: 9 }], { exerciseId: 'pushup' });
	await open(page, `/log/${id}`);
	await expect(row(page, 1)).toBeVisible();
	await expect(badge(page)).toHaveCount(0);
	await button(page, 'Gata exercițiul').tap();
	await button(page, 'Gata').tap();
	await expect.poll(async () => (await readLog(server.url, id))?.finishedAt).toBeTruthy();
	await open(page, `/log/${id}`);
	await expect(badge(page)).toHaveCount(1);
});
