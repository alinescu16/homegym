import { rmSync } from 'node:fs';
import { expect, test as base } from '@playwright/test';
import { restartServer, startServer, type Server } from './helpers';

export { expect };

type Fixtures = {
	/** Environment of the test's own server; set it with `test.use`. */
	serverEnv: Record<string, string>;
	/** A server of this test alone, with a new database. */
	server: Server & { restart: () => Promise<void> };
};

/** For every test that changes data: the shared server is used by both projects at once. */
export const test = base.extend<Fixtures>({
	serverEnv: [{}, { option: true }],
	server: async ({ serverEnv }, use) => {
		let running = await startServer({ env: serverEnv });
		const { url, dataDir, env } = running;
		await use({
			url,
			dataDir,
			env,
			output: () => running.output(),
			signal: (signal) => running.signal(signal),
			stop: (signal) => running.stop(signal),
			restart: async () => {
				running = await restartServer(running);
			}
		});
		await running.stop();
		rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
	},
	/** Whatever a test does, no page may ask for something that its policy forbids. */
	context: async ({ context }, use) => {
		const refused: string[] = [];
		context.on('console', (message) => {
			if (/Content Security Policy|Permissions policy/i.test(message.text()))
				refused.push(message.text());
		});
		await use(context);
		expect(refused).toEqual([]);
	},
	baseURL: async ({ server }, use) => use(server.url)
});
