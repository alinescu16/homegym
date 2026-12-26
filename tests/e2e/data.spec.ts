import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectAccessible, expectNoSidewaysScroll, seedEntry, tempDir } from './helpers';

const open = (page: Page) => page.goto('/setari/date', { waitUntil: 'networkidle' });
const now = (page: Page) => page.getByRole('button', { name: 'Fă o copie acum' });
const DONE = 'Am făcut copia.';
const today = () =>
	new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date());

function count(file: string): number {
	const db = new DatabaseSync(file, { readOnly: true });
	try {
		return Number(db.prepare('SELECT COUNT(*) AS n FROM sets').get()!.n);
	} finally {
		db.close();
	}
}
const seed = (url: string) =>
	seedEntry(url, {
		exerciseId: 'fullpushup',
		startedAt: Date.now() - 60_000,
		sets: [{ reps: 8 }, { reps: 7 }],
		finished: true,
		note: '=1+1; "x"'
	});

test('the last backup, and one now', async ({ page, server }) => {
	await page.goto('/setari', { waitUntil: 'networkidle' });
	await page.getByRole('link', { name: 'Date și copii' }).tap();
	await expect(page).toHaveURL('/setari/date');
	await expect(page.getByText(/^Ultima copie: azi, \d\d:\d\d · \d+ KB$/)).toBeVisible();
	const folder = join(server.dataDir, 'backups');
	await expect(page.getByText(folder)).toBeVisible();
	await expect(page.getByText('copia în', { exact: false })).toHaveCount(0);
	await expect(page.getByText('A doua copie', { exact: false })).toHaveCount(0);
	await expect(page.getByText('Pașii sunt în README.', { exact: false })).toBeVisible();
	await expectAccessible(page);

	await seed(server.url);
	const asked: string[] = [];
	page.on('request', (request) => {
		if (request.url().endsWith('/api/backup')) asked.push(request.method());
	});
	await now(page).dblclick();
	await expect(page.getByText(DONE)).toBeVisible();
	expect(asked).toEqual(['POST']);
	const [name, ...others] = readdirSync(folder);
	expect(others).toEqual([]);
	expect(name).toBe(`homegym-${today()}.db`);
	expect(count(join(folder, name))).toBe(2);
	await expectAccessible(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await expectNoSidewaysScroll(page);
});

test.describe('with a second folder', () => {
	const other = tempDir();
	const place = join(other, 'un-folder-cu-un-nume-foarte-lung-pe-calculatorul-din-birou');
	test.use({ serverEnv: { BACKUP_DIR: place } });
	// Not in `afterAll`, which gets a server of its own, and that one writes here again.
	test.afterEach(async ({ server }) => {
		await server.stop();
		rmSync(other, { recursive: true, force: true });
	});

	test('it has the copy too; when it is away the page says so', async ({ page, server }) => {
		await open(page);
		await expect(page.getByText(/^A doua copie: azi, \d\d:\d\d, în/)).toBeVisible();
		expect(readdirSync(place)).toEqual([`homegym-${today()}.db`]);

		rmSync(place, { recursive: true });
		writeFileSync(place, 'a file, not a folder');
		await now(page).tap();
		await expect(page.getByText(DONE)).toBeVisible();
		const refusal = page.getByText(`Nu am putut copia în ${place}.`);
		await expect(refusal).toBeVisible();
		await expect(refusal.locator('..').locator('svg')).toBeVisible();
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);
		await seed(server.url);

		rmSync(place);
		mkdirSync(place);
		await now(page).tap();
		await expect(refusal).toHaveCount(0);
		expect(count(join(place, `homegym-${today()}.db`))).toBe(2);
	});
});

test('the log and the database as files', async ({ page, server }) => {
	await seed(server.url);
	const temporary = () => readdirSync(tmpdir()).filter((name) => name.startsWith('homegym-export'));
	await open(page);
	const download = async (name: string) => {
		const [file] = await Promise.all([
			page.waitForEvent('download'),
			page.getByRole('link', { name }).tap()
		]);
		return { name: file.suggestedFilename(), path: await file.path() };
	};
	const csv = await download('Descarcă jurnalul (CSV)');
	expect(csv.name).toBe(`homegym-${today()}.csv`);
	const lines = readFileSync(csv.path, 'utf8').split('\r\n');
	expect(lines).toHaveLength(4);
	expect(lines[1]).toMatch(/;Push-up;1;8;nu;.*;"'=1\+1; ""x"""$/);

	const database = await download('Descarcă baza de date');
	expect(database.name).toBe(`homegym-${today()}.db`);
	expect(count(database.path)).toBe(2);
	expect(temporary()).toEqual([]);

	const response = await fetch(`${server.url}/api/export/jurnal.csv`);
	expect(response.headers.get('cache-control')).toBe('no-store');
	expect(response.headers.get('content-disposition')).toMatch(/^attachment; /);
	await response.arrayBuffer();
	expect((await fetch(`${server.url}/api/export/jurnal.json`)).status).toBe(404);
});

test('a backup only for our own pages', async ({ server }) => {
	const response = await fetch(`${server.url}/api/backup`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
		body: '{}'
	});
	expect(response.status).toBe(403);
});
