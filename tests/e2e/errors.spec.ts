import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectAccessible, expectNoSidewaysScroll, type Server } from './helpers';

/** What reads from it fails from now on. */
function breakTable(server: Server, table: string) {
	const db = new DatabaseSync(join(server.dataDir, 'homegym.db'));
	db.exec(`ALTER TABLE ${table} RENAME TO broken`);
	db.close();
}

/** Only our own words, and one way back. */
async function expectOurs(page: Page) {
	await expect(page).toHaveTitle('Ceva n-a mers · HomeGym');
	await expect(page.getByRole('main')).toHaveText(/^\s*Ceva n-a mers\s*Înapoi la Azi\s*$/);
	await expect(page.getByRole('main').getByRole('link')).toHaveAttribute('href', '/');
	await expect(page.locator('body')).not.toContainText(/error|internal|500/i);
	await expectAccessible(page);
	await expectNoSidewaysScroll(page);
}

test('a page that fails keeps the tabs and says it in Romanian', async ({ page, server }) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	breakTable(server, 'plans');
	expect((await page.goto('/plan'))?.status()).toBe(500);
	await expectOurs(page);
	const tabs = page.getByRole('navigation', { name: 'Principal' });
	await expect(tabs).toBeVisible();
});

test('when nothing of the app can be shown, the bare page is ours too', async ({
	page,
	server
}) => {
	breakTable(server, 'entries');
	expect((await page.goto('/'))?.status()).toBe(500);
	await expectOurs(page);
	await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
	await expect(page.getByRole('navigation')).toHaveCount(0);
});
