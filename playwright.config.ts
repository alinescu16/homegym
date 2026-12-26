import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import './scripts/quiet-sqlite.mjs';

const executablePath = process.env.PLAYWRIGHT_CHROME || undefined;
// Workers load this file again; the variable makes them share one folder.
const dataDir = (process.env.E2E_DATA_DIR ??= mkdtempSync(join(tmpdir(), 'homegym-e2e-')));

export default defineConfig({
	testDir: 'tests/e2e',
	globalSetup: './tests/e2e/setup.ts',
	use: {
		baseURL: 'http://127.0.0.1:4399',
		...(executablePath ? { launchOptions: { executablePath } } : { channel: 'chrome' }),
		locale: 'ro-RO',
		timezoneId: 'Europe/Bucharest'
	},
	projects: [
		{
			name: 'phone',
			use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
		},
		{
			name: 'tablet',
			testIgnore: ['server.spec.ts', 'scripts.spec.ts'],
			use: { viewport: { width: 820, height: 1180 }, hasTouch: true }
		}
	],
	webServer: {
		command: 'node scripts/start.mjs',
		url: 'http://127.0.0.1:4399',
		env: {
			HOST: '127.0.0.1',
			PORT: '4399',
			DATA_DIR: dataDir,
			// Set, so that nothing comes from a developer's own `.env`.
			MEDIA_DIR: '',
			BACKUP_DIR: '',
			// Doesn't exist: empty, it would find the real program.
			CLAUDE_PATH: resolve('tests/no-claude.mjs'),
			DEV_UI: '1',
			APP_TZ: ''
		},
		reuseExistingServer: false
	}
});
