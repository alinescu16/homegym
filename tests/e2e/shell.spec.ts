import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { box } from './helpers';

test('home has the title and the navigation in its place', async ({ page }, { project }) => {
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Azi');

	const navigation = page.getByRole('navigation', { name: 'Principal' });
	await expect(navigation.getByRole('link', { name: 'Azi' })).toHaveAttribute(
		'aria-current',
		'page'
	);
	const { x, y, width, height } = await box(navigation);
	const viewport = page.viewportSize()!;
	if (project.name === 'phone') {
		expect(y + height).toBe(viewport.height);
		expect(width).toBe(viewport.width);
	} else {
		expect(x).toBe(0);
		expect(width).toBeLessThanOrEqual(96);
	}
});

test('home shows the date of today', async ({ page }) => {
	await page.goto('/');
	const today = new Intl.DateTimeFormat('ro', {
		timeZone: 'Europe/Bucharest',
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	}).format(new Date());
	await expect(page.getByRole('main')).toContainText(today);
});

test('the skip link comes first and leads to the content', async ({ page }) => {
	await page.goto('/');
	await page.keyboard.press('Tab');
	const skip = page.getByRole('link', { name: 'Sari la conținut' });
	await expect(skip).toBeFocused();
	await expect(skip).toBeInViewport({ ratio: 1 });
	await page.keyboard.press('Enter');
	await expect(page.getByRole('main')).toBeFocused();
});

test('an unknown address has one way back', async ({ page }) => {
	const response = await page.goto('/nu-exista');
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagina nu există');
	const links = page.getByRole('main').getByRole('link');
	await expect(links).toHaveCount(1);
	await expect(links).toHaveAccessibleName('Înapoi la Azi');
	await links.click();
	await expect(page).toHaveURL('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Azi');
});

test('the manifest lets the app sit on the home screen', async ({ page, request }) => {
	await page.goto('/');
	const href = await page.locator('link[rel="manifest"]').getAttribute('href');
	const response = await request.get(href!);
	expect(response.headers()['content-type']).toContain('application/manifest+json');
	const manifest = (await response.json()) as { icons: { src: string }[] };
	expect(manifest).toMatchObject({ lang: 'ro', display: 'standalone', start_url: '/' });
	expect(manifest.icons.length).toBeGreaterThan(0);
	for (const { src } of manifest.icons) {
		expect((await request.get(src)).status(), src).toBe(200);
	}
	for (const link of await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').all()) {
		const icon = await link.getAttribute('href');
		expect((await request.get(icon!)).status(), icon!).toBe(200);
	}
});

test('Romanian letters come from the bundled font', async ({ page }) => {
	expect((await page.goto('/dev/ui'))?.status()).toBe(200);
	await page.evaluate(() => document.fonts.ready);
	const letters = page.getByTestId('letters');
	await expect(letters).toHaveText('ș ț ă â î Ș Ț Ă Â Î');

	const cdp = await page.context().newCDPSession(page);
	await cdp.send('DOM.enable');
	await cdp.send('CSS.enable');
	const { root } = await cdp.send('DOM.getDocument');
	const { nodeId } = await cdp.send('DOM.querySelector', {
		nodeId: root.nodeId,
		selector: '[data-testid="letters"]'
	});
	const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
	expect(fonts).toHaveLength(1);
	expect(fonts[0]).toMatchObject({ familyName: 'Geist', isCustomFont: true });
});

test('buttons are big enough to hit', async ({ page }) => {
	await page.goto('/dev/ui');
	const buttons = page.locator('[data-slot="button"]');
	expect(await buttons.count()).toBeGreaterThan(0);
	for (const button of await buttons.all()) {
		const { width, height } = await box(button);
		const large = (await button.getAttribute('data-size')) === 'lg';
		expect(height).toBeGreaterThanOrEqual(large ? 56 : 44);
		expect(width).toBeGreaterThanOrEqual(44);
	}
	expect(await page.locator('[data-slot="button"][data-size="lg"]').count()).toBeGreaterThan(0);
});

for (const path of ['/', '/nu-exista', '/dev/ui']) {
	test(`${path} passes axe`, async ({ page }) => {
		await page.goto(path);
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	});

	test(`${path} fits a width of 360 px`, async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 640 });
		await page.goto(path);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			360
		);
	});
}

test('a page can hide the tabs', async ({ page }) => {
	await page.goto('/dev/ui?tabs=0');
	await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(0);
	const { width, height } = await box(page.getByRole('link', { name: 'Înapoi' }).first());
	expect(width).toBeGreaterThanOrEqual(44);
	expect(height).toBeGreaterThanOrEqual(44);
});

test('nothing is loaded from elsewhere', async ({ page, baseURL }) => {
	const elsewhere: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.protocol.startsWith('http') && url.host !== new URL(baseURL!).host) {
			elsewhere.push(request.url());
		}
	});
	for (const path of ['/', '/dev/ui']) {
		await page.goto(path, { waitUntil: 'networkidle' });
	}
	expect(elsewhere).toEqual([]);
});
