// Draws the PNG icons from the SVG ones. Run by hand after changing an SVG:
// node scripts/make-icons.mjs
// Then raise the ?v= in app.html and manifest.webmanifest, or phones keep the old picture.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ICONS = [
	{ from: 'icon.svg', to: 'icon-192.png', size: 192 },
	{ from: 'icon.svg', to: 'icon-512.png', size: 512 },
	{ from: 'icon-maskable.svg', to: 'icon-maskable-512.png', size: 512 },
	// The system rounds the corners of this one itself.
	{ from: 'icon-maskable.svg', to: 'apple-touch-icon.png', size: 180 }
];

/** @param {string} name */
const file = (name) => fileURLToPath(new URL(`../static/${name}`, import.meta.url));

const executablePath = process.env.PLAYWRIGHT_CHROME;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
try {
	const page = await browser.newPage();
	for (const { from, to, size } of ICONS) {
		await page.setViewportSize({ width: size, height: size });
		await page.setContent(
			`<style>body { margin: 0 } svg { display: block }</style>${readFileSync(file(from), 'utf8')}`
		);
		await page.screenshot({ path: file(to), omitBackground: true });
	}
} finally {
	await browser.close();
}
