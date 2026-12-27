import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { fakeClaude, type FakeClaude } from '../fake-claude';
import { expect, test as base } from './fixtures';
import { expectAccessible, expectNoSidewaysScroll, planItem, planOf, send } from './helpers';

const test = base.extend<{ fake: FakeClaude }>({
	// eslint-disable-next-line no-empty-pattern -- Playwright wants a pattern
	fake: async ({}, use) => {
		const fake = fakeClaude();
		await use(fake);
		rmSync(fake.env.FAKE_CLAUDE_DIR, { recursive: true, force: true });
	}
});
test.setTimeout(60_000);

const button = (page: Page, name: string | RegExp) =>
	page.getByRole('button', { name, exact: true });
const useIt = (page: Page) => page.getByRole('switch', { name: 'Folosește Claude' });
const open = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });

async function seedPlan(url: string): Promise<void> {
	const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format();
	const plan = planOf(day, [planItem('fullpushup'), planItem('trxrow')]);
	expect((await send(url, 'PUT', `/api/plans/${randomUUID()}`, plan)).status).toBe(200);
}
const byRules = async (page: Page) => {
	await open(page, '/plan');
	await button(page, /^Sugestii( AI)?$/).tap();
	await expect(page.getByRole('heading', { name: 'Propunerea aplicației' })).toBeVisible();
	await expect(button(page, 'Acceptă tot și începe')).toBeVisible();
};

test.describe('with Claude', () => {
	test.use({ serverEnv: async ({ fake }, use) => use(fake.env) });

	test('the connection, also a slow one', async ({ page, fake }) => {
		await open(page, '/setari');
		await page.getByRole('link', { name: 'Claude' }).tap();
		await expect(page).toHaveURL('/setari/claude');
		await expectAccessible(page);
		await page.setViewportSize({ width: 360, height: 640 });
		await expectNoSidewaysScroll(page);

		fake.next({ mode: 'answer', output: { ok: true }, delayMs: 9000 });
		await button(page, 'Testează legătura').tap();
		await expect(page.getByText('Se testează…')).toBeVisible();
		await expectAccessible(page);
		await useIt(page).tap();
		await expect(useIt(page)).not.toBeChecked();
		await page.waitForTimeout(1000);
		await expect(page.getByText('Se testează…')).toBeVisible();
		await expect(page.getByText(/^Claude răspunde\. A durat (9|10) s\.$/)).toBeVisible({
			timeout: 15_000
		});
		expect(fake.calls()).toHaveLength(1);
		expect(fake.calls()[0].stdin.length).toBeLessThan(100);

		fake.next({ mode: 'signed_out' });
		await button(page, 'Testează legătura').tap();
		await expect(
			page.getByText(
				'Claude nu e conectat pe calculatorul pe care rulează aplicația. Deschide Claude Code acolo și intră în cont.'
			)
		).toBeVisible();
		await page.reload({ waitUntil: 'networkidle' });
		await expect(useIt(page)).not.toBeChecked();
	});

	test('switched off, the rules answer and nothing is asked', async ({ page, server, fake }) => {
		fake.next({ mode: 'signed_out' });
		await seedPlan(server.url);
		await open(page, '/plan');
		await expect(button(page, 'Cere părerea lui Claude')).toBeVisible();
		await open(page, '/setari/claude');
		const saved = page.waitForResponse('/api/settings');
		await useIt(page).tap();
		await saved;
		await open(page, '/plan');
		await expect(button(page, 'Începe sesiunea')).toBeVisible();
		await expect(button(page, 'Cere părerea lui Claude')).toHaveCount(0);
		await byRules(page);
		await expect(page.getByText('Claude', { exact: false })).toHaveCount(0);
		expect(fake.calls()).toEqual([]);
	});
});

test('without Claude Code on the laptop', async ({ page, server }) => {
	const MISSING = 'Nu găsesc Claude Code pe calculatorul pe care rulează aplicația.';
	await open(page, '/setari/claude');
	await button(page, 'Testează legătura').tap();
	await expect(page.getByText(MISSING)).toBeVisible();
	await byRules(page);
	await expect(page.getByText(MISSING)).toBeVisible();
	await button(page, 'Ascunde').tap();
	await seedPlan(server.url);
	await open(page, '/plan');
	await button(page, 'Cere părerea lui Claude').tap();
	await expect(page.getByText(MISSING)).toBeVisible();
	await expect(page.getByText('Verificările aplicației:')).toBeVisible();
	await expect(button(page, 'Începe sesiunea')).toBeVisible();
});
