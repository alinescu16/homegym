import { expect, test } from './fixtures';
import { expectAccessible, expectNoSidewaysScroll, seedEntry } from './helpers';

const SETS = { squat: 7, bench: 4, bbrow: 3, curl: 2 };

test.beforeEach(async ({ server, page }) => {
	for (const [exerciseId, sets] of Object.entries(SETS)) {
		await seedEntry(server.url, {
			exerciseId,
			startedAt: Date.now() - 60_000,
			finished: true,
			sets: Array.from({ length: sets }, () => ({ reps: 8 }))
		});
	}
	await page.goto('/');
	await expect(page.locator('[data-body] circle').first()).toBeVisible({ timeout: 20_000 });
});

test('the body turns under the finger, by keys and by the names of the muscles', async ({
	page
}) => {
	const body = page.getByRole('slider', { name: 'Rotește corpul' });
	const names = page.locator('[data-body] p');
	const angle = async () => Number(await body.getAttribute('aria-valuenow'));
	await body.scrollIntoViewIfNeeded();

	const region = page.getByRole('region', { name: 'Mușchi lucrați' });
	await region.getByRole('button', { name: /^Spate/ }).click();
	await expect(names.filter({ hasText: 'Spate' })).toBeVisible();
	await expect(names.filter({ hasText: 'Piept' })).toHaveCount(0);

	await body.focus();
	// Once it has turned to the back.
	let seen = -1;
	await expect.poll(async () => seen === (seen = await angle()), { intervals: [300] }).toBe(true);
	const before = seen;
	await page.keyboard.press('ArrowRight');
	await expect.poll(angle).toBe((before + 15) % 360);

	const at = (await body.boundingBox())!;
	await page.mouse.move(at.x + 100, at.y + 200);
	await page.mouse.down();
	await page.mouse.move(at.x + 200, at.y + 200, { steps: 5 });
	await page.waitForTimeout(100);
	await page.mouse.up();
	expect(await angle()).not.toBe((before + 15) % 360);
	await expectAccessible(page);
	await expectNoSidewaysScroll(page);
});

test('without WebGL the list of muscles stays', async ({ page }) => {
	await page.addInitScript(() => {
		HTMLCanvasElement.prototype.getContext = () => null;
	});
	await page.reload();
	const region = page.getByRole('region', { name: 'Mușchi lucrați' });
	await expect(region.locator('[data-body]')).toHaveCount(0);
	await expect(region.getByRole('listitem').filter({ hasText: 'Piept' })).toBeVisible();
});

test('the pelvic floor is counted, and said not to be on the model', async ({ page, server }) => {
	const region = page.getByRole('region', { name: 'Mușchi lucrați' });
	const note = region.getByText('Planșeul pelvin e în interior și nu se vede pe model.');
	await expect(note).toHaveCount(0);
	await seedEntry(server.url, {
		exerciseId: 'kegelhold',
		startedAt: Date.now() - 30_000,
		finished: true,
		sets: Array.from({ length: 12 }, () => ({ reps: 10 }))
	});
	await page.reload();
	await expect(page.locator('[data-body] circle').first()).toBeVisible({ timeout: 20_000 });
	await expect(note).toBeVisible();
	await expect(region.getByRole('button', { name: /^Planșeu pelvin 12/ })).toBeDisabled();
	await expect(page.locator('[data-body] p').filter({ hasText: 'Planșeu' })).toHaveCount(0);
	// Trained lightly, and every day: no limit is said to be passed.
	await expect(page.getByText(/^Planșeul pelvin are/)).toHaveCount(0);
	await expectAccessible(page);
	await expectNoSidewaysScroll(page);
});
