import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import type { EntryWithSets, LogPageData } from '../../src/lib/domain/log';
import type { PlanInput, PlanItem } from '../../src/lib/domain/plan';
import { giveEquipment } from '../equipment';

export async function box(locator: Locator) {
	const found = await locator.boundingBox();
	if (!found) throw new Error('The element has no box');
	return found;
}

/**
 * A finger that moves `dy` px, and `dx` across, and rests for `holdMs`, which stops the fling.
 * Before it moves it can wait for `waitMs`.
 * CDP's own scroll gesture moves nothing in headless Chrome.
 */
export async function swipe(
	page: Page,
	from: { x: number; y: number },
	dy: number,
	{
		steps = 12,
		holdMs = 120,
		waitMs = 0,
		dx = 0
	}: { steps?: number; holdMs?: number; waitMs?: number; dx?: number } = {}
): Promise<void> {
	const cdp = await page.context().newCDPSession(page);
	const touch = (type: 'touchStart' | 'touchMove', way: number) =>
		cdp.send('Input.dispatchTouchEvent', {
			type,
			touchPoints: [{ x: from.x + dx * way, y: from.y + dy * way }]
		});
	await touch('touchStart', 0);
	await delay(waitMs);
	for (let step = 1; step <= steps; step++) {
		await delay(16);
		await touch('touchMove', step / steps);
	}
	await delay(holdMs);
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await cdp.detach();
}

export function tempDir(): string {
	return mkdtempSync(join(tmpdir(), 'homegym-test-'));
}

export function portInUse(port: number): Promise<boolean> {
	return new Promise((done, fail) => {
		const probe = createServer()
			.once('error', (error: NodeJS.ErrnoException) =>
				error.code === 'EADDRINUSE' ? done(true) : fail(error)
			)
			.listen(port, '127.0.0.1', () => probe.close(() => done(false)));
	});
}

export function freePort(): Promise<number> {
	return new Promise((done, fail) => {
		const probe = createServer()
			.once('error', fail)
			.listen(0, '127.0.0.1', () => {
				const { port } = probe.address() as { port: number };
				probe.close(() => done(port));
			});
	});
}

const START_TIMEOUT_MS = 15_000;

export type Server = {
	url: string;
	dataDir: string;
	env: Record<string, string>;
	output: () => string;
	/** For SIGSTOP and SIGCONT: a laptop that hangs. */
	signal: (signal: NodeJS.Signals) => void;
	stop: (signal?: NodeJS.Signals) => Promise<{ code: number | null; ms: number }>;
};

/** Gives a new server the equipment of the tests; the server reads it with every request. */
export function equip(dataDir: string): void {
	const db = new DatabaseSync(join(dataDir, 'homegym.db'));
	db.exec('PRAGMA busy_timeout = 5000');
	giveEquipment(db);
	db.close();
}

/** Starts the built app with `scripts/start.mjs`; resolves once it listens. */
export async function startServer(
	options: { dataDir?: string; env?: Record<string, string> } = {}
): Promise<Server> {
	const dataDir = options.dataDir ?? tempDir();
	const env = options.env ?? {};
	const child = spawn(process.execPath, [resolve('scripts/start.mjs')], {
		env: {
			...process.env,
			HOST: '127.0.0.1',
			PORT: String(await freePort()),
			DATA_DIR: dataDir,
			// Set, so that nothing comes from a developer's own `.env`.
			MEDIA_DIR: '',
			BACKUP_DIR: '',
			// Doesn't exist: empty, it would find the real program.
			CLAUDE_PATH: resolve('tests/no-claude.mjs'),
			DEV_UI: '',
			APP_TZ: '',
			ALLOWED_HOSTS: '',
			...env
		},
		stdio: ['ignore', 'pipe', 'pipe']
	});
	let output = '';
	const exited = new Promise<number | null>((done) => child.once('exit', done));

	let timer: NodeJS.Timeout | undefined;
	const url = await new Promise<string>((done, fail) => {
		timer = setTimeout(() => {
			child.kill('SIGKILL');
			fail(new Error(`Server didn't start in ${START_TIMEOUT_MS} ms:\n${output}`));
		}, START_TIMEOUT_MS);
		const collect = (chunk: Buffer) => {
			output += chunk.toString();
			const port = /Listening on \S+:(\d+)/.exec(output)?.[1];
			if (port) done(`http://127.0.0.1:${port}`);
		};
		child.stdout.on('data', collect);
		child.stderr.on('data', collect);
		child.once('error', fail);
		// 'close', not 'exit': by then all output has arrived.
		child.once('close', (code) => fail(new Error(`Server exited with code ${code}:\n${output}`)));
	}).finally(() => clearTimeout(timer));
	if (!options.dataDir) equip(dataDir);

	return {
		url,
		dataDir,
		env,
		output: () => output,
		signal: (signal) => void child.kill(signal),
		stop: async (signal = 'SIGTERM') => {
			const from = Date.now();
			child.kill(signal);
			return { code: await exited, ms: Date.now() - from };
		}
	};
}

/** Stops the server, if it still runs, and starts it on the same port and folder. */
export async function restartServer(server: Server): Promise<Server> {
	await server.stop();
	const { port } = new URL(server.url);
	return startServer({ dataDir: server.dataDir, env: { ...server.env, PORT: port } });
}

/** A write as the app's own pages send it. */
export function send(
	url: string,
	method: 'PATCH' | 'PUT' | 'DELETE' | 'POST',
	path: string,
	body?: object
): Promise<Response> {
	return fetch(url + path, {
		method,
		headers: { 'content-type': 'application/json', origin: url },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
}

export const patch = (url: string, path: string, body: object): Promise<Response> =>
	send(url, 'PATCH', path, body);

/** The exercises of the last plan of a day, in their order; null without any plan. */
export function readPlanIds(server: Server): string[] | null {
	const db = new DatabaseSync(join(server.dataDir, 'homegym.db'), { readOnly: true });
	const plan = db
		.prepare('SELECT id FROM plans WHERE day IS NOT NULL ORDER BY day DESC LIMIT 1')
		.get();
	const items = db
		.prepare('SELECT exercise_id AS id FROM plan_items WHERE plan_id = ? ORDER BY position')
		.all(plan?.id ?? null);
	db.close();
	return plan ? items.map(({ id }) => String(id)) : null;
}

/** An entry written step by step, each at its own time, so that old data is really old. */
export async function seedEntry(
	url: string,
	options: {
		exerciseId: string;
		startedAt: number;
		sets: {
			startedAt?: number;
			stoppedAt?: number;
			reps?: number;
			weightG?: number;
			durationMs?: number;
			toFailure?: boolean;
		}[];
		finished?: boolean;
		logType?: string;
		load?: string;
		barCounted?: boolean;
		feel?: 'easy' | 'right' | 'hard';
		note?: string;
		planItemId?: string;
	}
): Promise<{ id: string; setIds: string[] }> {
	const send = async (path: string, body: object) => {
		const response = await patch(url, path, body);
		if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
	};
	const { exerciseId, startedAt, sets, finished, feel, note, planItemId } = options;
	const id = randomUUID();
	const entry = `/api/entries/${id}`;
	await send(entry, {
		exerciseId,
		exerciseName: exerciseId,
		logType: options.logType ?? 'reps',
		load: options.load ?? 'none',
		barCounted: options.barCounted ?? true,
		startedAt,
		createdAt: startedAt,
		...(feel === undefined ? {} : { feel }),
		...(note === undefined ? {} : { note }),
		...(planItemId === undefined ? {} : { planItemId }),
		at: startedAt
	});
	const setIds: string[] = [];
	let at = startedAt;
	for (const { startedAt: from, stoppedAt, durationMs, ...rest } of sets) {
		const setId = randomUUID();
		// Without the clock: a millisecond apart, which keeps the order.
		const createdAt = from ?? at + 1;
		const created = { entryId: id, createdAt, ...(from === undefined ? {} : { startedAt: from }) };
		const duration =
			durationMs ?? (from === undefined || stoppedAt === undefined ? undefined : stoppedAt - from);
		const done = {
			...rest,
			...(stoppedAt === undefined ? {} : { stoppedAt }),
			...(duration === undefined ? {} : { durationMs: duration })
		};
		await send(`/api/sets/${setId}`, { ...created, at: createdAt });
		at = stoppedAt ?? createdAt;
		if (Object.keys(done).length) await send(`/api/sets/${setId}`, { ...done, at });
		setIds.push(setId);
	}
	if (finished) await send(entry, { finishedAt: at, at });
	return { id, setIds };
}

/** The main button of the logging page, which doesn't listen for 700 ms after it has changed. */
export async function pressMain(page: Page, name: string): Promise<void> {
	await page.waitForTimeout(750);
	await page.getByRole('button', { name, exact: true }).tap();
}

/** Taps the rows of a wheel until it stands at `option`. */
export async function pick(
	page: Page,
	name: string,
	option: string,
	within: Page | Locator = page
): Promise<void> {
	const wheel = within.getByRole('listbox', { name, exact: true });
	for (let turn = 0; turn < 25; turn++) {
		const target = wheel.getByRole('option', { name: option, exact: true });
		if ((await target.getAttribute('aria-selected')) === 'true') return;
		await wheel.scrollIntoViewIfNeeded();
		const [area, row] = [await box(wheel), await box(target)];
		const middle = row.y + row.height / 2;
		const y =
			middle < area.y
				? area.y + 24
				: middle > area.y + area.height
					? area.y + area.height - 24
					: middle;
		await page.touchscreen.tap(area.x + area.width / 2, y);
		await page.waitForTimeout(250);
	}
	throw new Error(`${option} wasn't reached`);
}

/** Once nothing moves any more but a spinner. */
export async function expectStill(page: Page): Promise<void> {
	await page.waitForFunction(
		() =>
			// What moves without the browser's own animations says so.
			!document.querySelector('[data-moving]') &&
			document.getAnimations().every(
				(a) =>
					a.playState !== 'running' ||
					a.timeline !== document.timeline ||
					// A spinner never stops.
					a.effect?.getTiming().iterations === Infinity
			)
	);
}

/** Accessible as it stands. */
export async function expectAccessible(page: Page): Promise<void> {
	await expectStill(page);
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
	const { width } = page.viewportSize()!;
	// Just after a change of the size the old layout may still be measured.
	await expect
		.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
		.toBeLessThanOrEqual(width);
}

/** An entry as the server has it. */
export async function readLog(url: string, id: string): Promise<EntryWithSets | null> {
	const response = await fetch(`${url}/api/log/${id}`);
	return response.ok ? ((await response.json()) as LogPageData).entry : null;
}

/** The zone in which it is now between 20:00 and 20:59, so "today at 11:05" is past. */
export function eveningTz(): string {
	const offset = ((20 - new Date().getUTCHours() + 36) % 24) - 12;
	// The signs of these names are the other way round.
	return offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
}

export const planItem = (exerciseId: string, fields: Partial<PlanItem> = {}): PlanItem => ({
	id: randomUUID(),
	exerciseId,
	sets: 3,
	targetLow: 5,
	targetHigh: 8,
	weightG: null,
	...fields
});

export const planOf = (day: string, items: PlanItem[]): PlanInput => ({
	day,
	name: null,
	minutes: 60,
	items
});

/** Opens the calendar of Azi and Progres to the whole month, from the bar under the week. */
export async function showMonth(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Arată toată luna', exact: true }).tap();
	await expect(page.getByRole('grid')).toBeVisible();
	await expectStill(page);
}

/** Pushes a card or a row aside, by this part of its width. */
export async function push(page: Page, card: Locator, part: number): Promise<void> {
	await card.scrollIntoViewIfNeeded();
	const { x, y, width, height } = await box(card);
	const from = { x: x + width * (part > 0 ? 0.3 : 0.7), y: y + height / 2 };
	await swipe(page, from, 0, { dx: width * part });
}
